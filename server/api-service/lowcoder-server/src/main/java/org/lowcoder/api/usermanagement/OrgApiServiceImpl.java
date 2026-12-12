package org.lowcoder.api.usermanagement;

import lombok.extern.slf4j.Slf4j;
import org.apache.commons.collections4.SetUtils;
import org.apache.commons.lang3.Strings;
import org.apache.commons.lang3.tuple.Pair;
import org.lowcoder.api.authentication.dto.OrganizationDomainCheckResult;
import org.lowcoder.api.bizthreshold.AbstractBizThresholdChecker;
import org.lowcoder.api.config.ConfigView;
import org.lowcoder.api.home.SessionUserService;
import org.lowcoder.api.usermanagement.view.OrgMemberListView;
import org.lowcoder.api.usermanagement.view.OrgMemberListView.OrgMemberView;
import org.lowcoder.api.usermanagement.view.OrgView;
import org.lowcoder.api.usermanagement.view.UpdateOrgRequest;
import org.lowcoder.api.usermanagement.view.UpdateRoleRequest;
import org.lowcoder.api.util.Pagination;
import org.lowcoder.domain.authentication.AuthenticationService;
import org.lowcoder.domain.authentication.FindAuthConfig;
import org.lowcoder.domain.group.service.GroupService;
import org.lowcoder.domain.organization.event.OrgMemberLeftEvent;
import org.lowcoder.domain.organization.model.MemberRole;
import org.lowcoder.domain.organization.model.OrgMember;
import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.model.Organization.OrganizationCommonSettings;
import org.lowcoder.domain.organization.model.OrganizationDomain;
import org.lowcoder.domain.organization.service.OrgMemberService;
import org.lowcoder.domain.organization.service.OrganizationService;
import org.lowcoder.domain.user.model.Connection;
import org.lowcoder.domain.user.model.User;
import org.lowcoder.domain.user.service.UserService;
import org.lowcoder.infra.serverlog.ServerLogService;
import org.lowcoder.sdk.auth.AbstractAuthConfig;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.CommonConfig.Workspace;
import org.lowcoder.sdk.constants.WorkspaceMode;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.lowcoder.sdk.util.UriUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.http.codec.multipart.Part;
import org.springframework.stereotype.Service;
import reactor.core.publisher.Mono;
import reactor.core.publisher.Flux;
import org.lowcoder.domain.group.service.GroupMemberService;
import org.lowcoder.domain.group.model.GroupMember;

import java.util.*;
import java.util.stream.Collectors;

import static org.lowcoder.sdk.exception.BizError.LAST_ADMIN_CANNOT_LEAVE_ORG;
import static org.lowcoder.sdk.exception.BizError.UNSUPPORTED_OPERATION;
import static org.lowcoder.sdk.util.ExceptionUtils.deferredError;
import static org.lowcoder.sdk.util.ExceptionUtils.ofError;
import static org.lowcoder.sdk.util.StreamUtils.collectSet;
import reactor.util.function.Tuple2;
import reactor.util.function.Tuples;

@Slf4j
@Service
public class OrgApiServiceImpl implements OrgApiService {

    private static final String BAD_REQUEST = "BAD_REQUEST";
    private static final String LAST_ADMIN_CANNOT_LEAVE_ORG_KEY = "LAST_ADMIN_CANNOT_LEAVE_ORG";

    @Autowired
    private SessionUserService sessionUserService;
    @Autowired
    private OrgMemberService orgMemberService;
    @Autowired
    private UserService userService;
    @Autowired
    private OrganizationService organizationService;
    @Autowired
    private AbstractBizThresholdChecker bizThresholdChecker;
    @Autowired
    private ApplicationContext applicationContext;
    @Autowired
    private CommonConfig commonConfig;
    @Autowired
    private GroupService groupService;
    @Autowired
    private AuthenticationService authenticationService;
    @Autowired
    private ServerLogService serverLogService;
    @Autowired
    private GroupMemberService groupMemberService;

    @Override
    public Mono<OrgMemberListView> getOrganizationMembers(String orgId, int page, int count) {
        return sessionUserService.getVisitorId()
                .flatMap(visitorId -> orgMemberService.getOrgMember(orgId, visitorId))
                .switchIfEmpty(deferredError(BizError.NOT_AUTHORIZED, "NOT_AUTHORIZED"))
                .then(getOrgMemberListView(orgId, page, count));
    }

    private Mono<OrgMemberListView> getOrgMemberListView(String orgId, int page, int count) {
        return orgMemberService.getOrganizationMembers(orgId)
                .collectList()
                .flatMap(orgMembers -> {
                    List<String> userIds = orgMembers.stream()
                            .map(OrgMember::getUserId)
                            .collect(Collectors.toList());
                    Mono<Map<String, User>> users = userService.getByIds(userIds);

                    return users.map(map -> {
                        var list = orgMembers.stream()
                            .map(orgMember -> {
                                User user = map.get(orgMember.getUserId());
                                if (user == null) {
                                    log.warn("user {} not exist and will be removed from the result.", orgMember.getUserId());
                                    return null;
                                }
                                return build(user, orgMember);
                            })
                            .filter(Objects::nonNull)
                            .collect(Collectors.toList());
                        var pageTotal = list.size();
                        list = Pagination.pageOf(list, page, count);
                        return Pair.of(list, pageTotal);
                    });
                })
                .zipWith(sessionUserService.getVisitorOrgMemberCache())
                .map(tuple -> {
                    List<OrgMemberView> orgMemberViews = tuple.getT1().getLeft();
                    var pageTotal = tuple.getT1().getRight();
                    OrgMember orgMember = tuple.getT2();
                    return OrgMemberListView.builder()
                            .members(orgMemberViews)
                            .total(pageTotal)
                            .pageNum(page)
                            .pageSize(count)
                            .visitorRole(orgMember.getRole().getValue())
                            .build();
                });
    }

    protected OrgMemberView build(User user, OrgMember orgMember) {
        String orgId = orgMember.getOrgId();
        return OrgMemberView.builder()
                .name(user.getName())
                .userId(user.getId())
                .role(orgMember.getRole().getValue())
                .avatarUrl(user.getAvatarUrl())
                .joinTime(orgMember.getJoinTime())
                .rawUserInfos(findRawUserInfos(user, orgId))
                .build();
    }

    protected Map<String, Map<String, Object>> findRawUserInfos(User user, String orgId) {
        return SetUtils.emptyIfNull(user.getConnections())
                .stream()
                .filter(connection -> {
                    if (commonConfig.isCloud()) {
                        return connection.containOrg(orgId);
                    }
                    return true;
                })
                .collect(Collectors.toMap(Connection::getSource, Connection::getRawUserInfo, (map, map2) -> map));
    }

    /**
     * Sets a member's role in the organization, for a visitor who is ADMIN or SUPER_ADMIN of it; the SUPER_ADMIN role is
     * neither granted nor changed and the last ADMIN keeps that role ({@link #checkRoleChangeAllowed}), and granting ADMIN
     * is checked against the developer quota.
     */
    @Override
    public Mono<Boolean> updateRoleForMember(String orgId, UpdateRoleRequest updateRoleRequest) {
        return checkVisitorAdminRole(orgId)
                .then(checkRoleChangeAllowed(orgId, updateRoleRequest))
                .then(checkDeveloperCount(orgId, updateRoleRequest.getRole(), updateRoleRequest.getUserId()))
                .then(orgMemberService.updateMemberRole(orgId,
                        updateRoleRequest.getUserId(),
                        MemberRole.fromValue(updateRoleRequest.getRole())));
    }

    /**
     * Sets the slug for an admin of the organization (ADMIN or SUPER_ADMIN, {@link #checkVisitorAdminRole}; NEW-102: any
     * signed-in user could). Limits: {@code orgId} is the object id, not converted from a gid or slug, as before, so a
     * gid or slug answers NOT_AUTHORIZED; the slug rules are {@code OrganizationService.updateSlug}'s; the answer is
     * the organization without its auth configs (D-14).
     */
    @Override
    public Mono<Organization> updateSlug(String orgId, String slug) {
        return checkVisitorAdminRole(orgId)
                .then(Mono.defer(() -> organizationService.updateSlug(orgId, slug)));
    }

    /**
     * The organization for a member of it, whatever the role; with {@code withDeleted} (deleted organizations
     * included) also for the instance's super admin, the stored user's {@code superAdmin} flag (not an
     * organization role), read as {@code ConfigController.updateServerConfig} reads it. Anyone else gets
     * NOT_AUTHORIZED before this method reads the organization ({@code organizationService.getActiveByObjectId} or {@code
     * getByObjectIdWithDeleted}, the exact object id that was authorized, never a slug or gid of another organization),
     * whether it exists or not (NEW-102: any signed-in user read any organization). Limits:
     * the answer carries no auth configs (D-14); its common settings are complete for a member with the {@code ADMIN} or
     * {@code SUPER_ADMIN} role and {@link OrganizationCommonSettings#sanitized()} (no npm registry credentials, no
     * password-reset template) for every other reader, the instance super admin who is not a member included; a deleted organization is read, with {@code withDeleted}, by its former members
     * until the asynchronous cleanup that follows its deletion ({@code OrgAndGroupEventListener.onOrgDeleted}) has
     * removed their memberships, and by all of them whose membership deletion did not happen (it is the listener's
     * first step; a later step failing for good does not undo it); that cleanup keeps every membership with the
     * organization role SUPER_ADMIN ({@code BiRelationServiceImpl.removeAllBiRelations}), so a former member with
     * that role (an organization role, not the {@code superAdmin} flag) keeps reading the deleted organization
     * with {@code withDeleted} after the cleanup, while every other former member loses it unless the instance
     * super admin exception admits them (a former MEMBER or ADMIN whose stored user has the flag, reading with
     * {@code withDeleted}); the membership check and the organization read are two separate operations, not one
     * atomic step, so a membership removed between them (by that cleanup or by a member's removal) still lets that
     * one read through; the super admin's exception holds for every organization {@code withDeleted} reads, active
     * ones included, and only with {@code withDeleted}; a null {@code superAdmin} flag, or a visitor with no
     * stored user, counts as not a super admin; an organization the visitor may read but that is not found answers
     * the read's UNABLE_TO_FIND_VALID_ORG, as before; {@code orgId} is the object id: the controller converts a
     * gid or slug first, querying the organizations' slugs for a non-blank key and their gids for a key with a
     * hyphen that matches no slug, before this method runs, and a key with a hyphen that names no
     * organization's slug or gid is refused with the same NOT_AUTHORIZED, to anyone, the instance's super admin included,
     * before this check (NEW-132); a key without a hyphen that names no organization is not refused there, and this check
     * and the read decide, as above.
     */
    @Override
    public Mono<Organization> getOrganization(String orgId, boolean withDeleted) {
        return visitorOrgMember(orgId).map(Optional::of).defaultIfEmpty(Optional.empty())
                .filterWhen(member -> member.isPresent() || !withDeleted ? Mono.just(member.isPresent()) : visitorIsInstanceSuperAdmin())
                .switchIfEmpty(deferredError(BizError.NOT_AUTHORIZED, "NOT_AUTHORIZED"))
                .flatMap(member -> (withDeleted ? organizationService.getByObjectIdWithDeleted(orgId) : organizationService.getActiveByObjectId(orgId))
                        .doOnNext(organization -> {
                            if (member.filter(OrgApiServiceImpl::isAdmin).isEmpty()) {
                                organization.setCommonSettings(organization.getCommonSettings().sanitized());
                            }
                        }));
    }

    /**
     * The visitor's membership of the organization, any role; empty when the visitor is not a member.
     */
    private Mono<OrgMember> visitorOrgMember(String orgId) {
        return sessionUserService.getVisitorId()
                .flatMap(visitor -> orgMemberService.getOrgMember(orgId, visitor));
    }

    /**
     * Whether the visitor's stored user has the {@code superAdmin} flag; null, false or no stored user is false.
     */
    private Mono<Boolean> visitorIsInstanceSuperAdmin() {
        return sessionUserService.getVisitorId()
                .flatMap(userService::findById)
                .map(user -> Boolean.TRUE.equals(user.getSuperAdmin()))
                .defaultIfEmpty(false);
    }

    @Override
    public Mono<OrgMember> checkVisitorAdminRole(String orgId) {
        return sessionUserService.getVisitorId()
                .flatMap(visitor -> orgMemberService.getOrgMember(orgId, visitor))
                .filter(OrgApiServiceImpl::isAdmin)
                .switchIfEmpty(deferredError(BizError.NOT_AUTHORIZED, "NOT_AUTHORIZED"));
    }

    /** Whether the membership carries the {@code ADMIN} or {@code SUPER_ADMIN} role of the organization. */
    private static boolean isAdmin(OrgMember orgMember) {
        return orgMember.getRole() == MemberRole.ADMIN || orgMember.getRole() == MemberRole.SUPER_ADMIN;
    }

    /**
     * The visitor's membership of the organization, any role (NEW-132); NOT_AUTHORIZED when the visitor is not a member, the
     * answer the other organization routes give a non-member, so that an organization that exists and one that does not cannot
     * be told apart. Limits: the membership is the stored one, whatever the organization's state; the instance super admin is
     * a member only through a membership row, as for every route that uses this check.
     */
    @Override
    public Mono<OrgMember> checkVisitorMember(String orgId) {
        return visitorOrgMember(orgId)
                .switchIfEmpty(deferredError(BizError.NOT_AUTHORIZED, "NOT_AUTHORIZED"));
    }

    /**
     * Refuses, with UNSUPPORTED_OPERATION, the requested role SUPER_ADMIN and any change to a member who has it, whoever
     * the visitor is (BF-005): that role is given only by the super admin setup
     * ({@code OrgMemberService.addToAllOrgAsAdminIfNot}). Also refuses, with LAST_ADMIN_CANNOT_LEAVE_ORG, a change that takes
     * the role ADMIN from the only member who has it, by the ADMIN rule of {@link #leaveOrganization}. Deferred, so the
     * target's membership is read only once the visitor has passed the admin check.
     * <p>
     * Limits: only the role ADMIN counts, so the last ADMIN keeps it even when a SUPER_ADMIN is also a member. The two reads
     * and the update are not atomic: two concurrent changes, or a change and a leave or removal, of the last two ADMINs can
     * both pass. An unknown role name is not refused as such (it is written as MEMBER, {@link MemberRole#fromValue}, and so
     * counts as taking the role ADMIN), and neither is a target who is not a member: the update then changes nothing and
     * answers false (BF-130: it answered true), the answer of {@code OrgMemberService.updateMemberRole}.
     */
    private Mono<Void> checkRoleChangeAllowed(String orgId, UpdateRoleRequest updateRoleRequest) {
        return Mono.defer(() -> {
            MemberRole requested = MemberRole.fromValue(updateRoleRequest.getRole());
            if (requested == MemberRole.SUPER_ADMIN) {
                return Mono.error(new BizException(UNSUPPORTED_OPERATION, BAD_REQUEST));
            }
            return orgMemberService.getOrgMember(orgId, updateRoleRequest.getUserId())
                    .flatMap(target -> {
                        if (target.getRole() == MemberRole.SUPER_ADMIN) {
                            return Mono.error(new BizException(UNSUPPORTED_OPERATION, BAD_REQUEST));
                        }
                        boolean losesAdminRole = target.getRole() == MemberRole.ADMIN && requested != MemberRole.ADMIN;
                        return losesAdminRole ? checkNotLastAdmin(orgId, target.getUserId()) : Mono.empty();
                    });
        });
    }

    /** Refuses, with LAST_ADMIN_CANNOT_LEAVE_ORG, when {@code userId} is the organization's only ADMIN. */
    private Mono<Void> checkNotLastAdmin(String orgId, String userId) {
        return orgMemberService.getAllOrgAdmins(orgId)
                .filter(orgAdmins -> isLastAdmin(orgAdmins, userId))
                .flatMap(__ -> ofError(LAST_ADMIN_CANNOT_LEAVE_ORG, LAST_ADMIN_CANNOT_LEAVE_ORG_KEY));
    }

    private Mono<Void> checkDeveloperCount(String orgId, String role, String userId) {
        if (!MemberRole.isAdmin(role)) {
            return Mono.empty();
        }
        return groupService.getDevGroup(orgId)
                .flatMap(group -> bizThresholdChecker.checkMaxDeveloperCount(orgId, group.getId(), userId));
    }


    @Override
    public Mono<Boolean> switchCurrentOrganizationTo(String nextCurrentOrgId) {
        return sessionUserService.getVisitorId()
                .flatMap(it -> switchCurrentOrganizationTo(it, nextCurrentOrgId));
    }

    @Override
    public Mono<Boolean> switchCurrentOrganizationTo(String userId, String nextCurrentOrgId) {
        return orgMemberService.getAllActiveOrgs(userId).collectList()
                .defaultIfEmpty(Collections.emptyList())
                .flatMap(orgMembers -> {
                    if (!collectSet(orgMembers, OrgMember::getOrgId).contains(nextCurrentOrgId)) {
                        return Mono.error(new BizException(BizError.INVALID_ORG_ID, "INVALID_ORG_ID"));
                    }

                    Optional<OrgMember> previousCurrentOrgMember = orgMembers.stream()
                            .filter(OrgMember::isCurrentOrg)
                            .findFirst();
                    if (previousCurrentOrgMember.isPresent()) {
                        OrgMember orgMember = previousCurrentOrgMember.get();
                        String previousCurrentOrgId = orgMember.getOrgId();
                        if (Strings.CS.equals(previousCurrentOrgId, nextCurrentOrgId)) {
                            return Mono.just(true);
                        }
                        return orgMemberService.removeCurrentOrgMark(previousCurrentOrgId, userId)
                                .flatMap(removeResult -> {
                                    if (removeResult) {
                                        return orgMemberService.markAsUserCurrentOrgId(nextCurrentOrgId, userId);
                                    }
                                    return Mono.error(new BizException(BizError.SWITCH_CURRENT_ORG_ERROR, "SWITCH_CURRENT_ORG_ERROR"));
                                });
                    }
                    return orgMemberService.markAsUserCurrentOrgId(nextCurrentOrgId, userId);
                });
    }

    /**
     * The visitor leaves the organization. LAST_ADMIN_CANNOT_LEAVE_ORG for the only ADMIN, and for a SUPER_ADMIN who is the
     * only administrator: no ADMIN and no other SUPER_ADMIN is left (issue #2164: a deployment without any administrator
     * opens forced registration again, {@code OrgMemberService.doesAtleastOneAdminExist}).
     * <p>
     * Limits: the reads and the removal are not atomic, so two administrators leaving at once can both pass.
     */
    @Override
    public Mono<Boolean> leaveOrganization(String orgId) {
        return checkVisitorMember(orgId).flatMap(visitorMember -> Mono.zip(sessionUserService.getVisitorId(), orgMemberService.getAllOrgAdmins(orgId))
                .flatMap(tuple -> {
                    String visitorId = tuple.getT1();
                    List<OrgMember> orgAdmins = tuple.getT2();
                    return isLastAdministrator(visitorMember, visitorId, orgAdmins)
                            .flatMap(isLast -> {
                                if (isLast) {
                                    return ofError(LAST_ADMIN_CANNOT_LEAVE_ORG, LAST_ADMIN_CANNOT_LEAVE_ORG_KEY);
                                }
                                return orgMemberService.removeMember(orgId, visitorId)
                                        .handle((result, sink) -> {
                                            if (result) {
                                                applicationContext.publishEvent(new OrgMemberLeftEvent(orgId, visitorId));
                                                sink.next(true);
                                                return;
                                            }
                                            sink.next(false);
                                        });
                            });
                }));
    }

    /** Whether the visitor's leaving is refused, by the rules of {@link #leaveOrganization}. */
    private Mono<Boolean> isLastAdministrator(OrgMember visitorMember, String visitorId, List<OrgMember> orgAdmins) {
        if (isLastAdmin(orgAdmins, visitorId)) {
            return Mono.just(true);
        }
        if (visitorMember.getRole() != MemberRole.SUPER_ADMIN || !orgAdmins.isEmpty()) {
            return Mono.just(false);
        }
        return orgMemberService.getAllOrgSuperAdmins(visitorMember.getOrgId())
                .map(superAdmins -> isLastAdmin(superAdmins, visitorId));
    }

    @Override
    public Mono<Boolean> deleteLogo(String orgId) {
        return checkVisitorAdminRole(orgId)
                .then(organizationService.deleteLogo(orgId));
    }

    @Override
    public Mono<Boolean> uploadLogo(String orgId, Mono<Part> fileMono) {
        return checkVisitorAdminRole(orgId)
                .then(fileMono)
                .flatMap(file -> organizationService.uploadLogo(orgId, file));
    }

    /**
     * Whether {@code userId} is the only member of {@code orgAdmins}, the members of one role
     * ({@link OrgMemberService#getAllOrgAdmins} or {@link OrgMemberService#getAllOrgSuperAdmins}).
     */
    private static boolean isLastAdmin(List<OrgMember> orgAdmins, String userId) {
        return orgAdmins.size() == 1 && orgAdmins.get(0).getUserId().equals(userId);
    }

    /**
     * Remove the specified user from the organization, and if in enterprise mode, mark the user deleted. The target must
     * be removable ({@link #checkMemberRemovable}).
     */
    @Override
    public Mono<Boolean> removeUserFromOrg(String orgId, String userId) {
        return checkVisitorAdminRole(orgId)
                .then(checkMemberRemovable(orgId, userId))
                .then(orgMemberService.removeMember(orgId, userId))
                .doOnNext(result -> {
                    if (result) {
                        applicationContext.publishEvent(new OrgMemberLeftEvent(orgId, userId));
                    }
                })
                .delayUntil(__ -> userService.markUserDeletedAndInvalidConnectionsAtEnterpriseMode(userId));
    }

    /**
     * Refuses, before anything is removed (BF-072), the removal of a SUPER_ADMIN, with UNSUPPORTED_OPERATION as for a change
     * of that role ({@link #checkRoleChangeAllowed}), and of the last ADMIN, with LAST_ADMIN_CANNOT_LEAVE_ORG by the
     * ADMIN rule of {@link #leaveOrganization}, so an admin cannot remove themselves or be removed when no other ADMIN is left.
     * Deferred, so the target is read only once the visitor has passed the admin check.
     * <p>
     * Limits: as for an ADMIN who {@link #leaveOrganization leaves}, only the role ADMIN counts, so the last ADMIN is kept even when a SUPER_ADMIN
     * is also a member; a target who is not a member is not refused (the removal then answers false). The two reads and the
     * removal are not atomic: two concurrent removals of the last two ADMINs can both pass.
     */
    private Mono<Void> checkMemberRemovable(String orgId, String userId) {
        return Mono.defer(() -> orgMemberService.getOrgMember(orgId, userId)
                .flatMap(target -> {
                    if (target.getRole() == MemberRole.SUPER_ADMIN) {
                        return Mono.error(new BizException(UNSUPPORTED_OPERATION, BAD_REQUEST));
                    }
                    return target.getRole() == MemberRole.ADMIN ? checkNotLastAdmin(orgId, userId) : Mono.empty();
                }));
    }

    @Override
    public Mono<Boolean> removeOrg(String orgId) {
        return checkVisitorAdminRole(orgId)
                .then(Mono.defer(() -> {
                    Workspace workspace = commonConfig.getWorkspace();
                    if (workspace.getMode() == WorkspaceMode.ENTERPRISE && orgId.equals(workspace.getEnterpriseOrgId())) {
                        return Mono.error(new BizException(UNSUPPORTED_OPERATION, BAD_REQUEST));
                    }
                    return Mono.empty();
                }))
                .then(organizationService.delete(orgId));
    }

    /**
     * Creates an organization for the visitor in SAAS mode from the request's {@code name}, {@code contactName},
     * {@code contactEmail} and {@code contactPhoneNumber} only; the gid is the server's, a time-ordered UUID
     * (NEW-103, NEW-88). Every other field of the request ({@code id}, {@code gid}, {@code slug},
     * {@code organizationDomain} and its auth configs, {@code source}, {@code thirdPartyCompanyId},
     * {@code isAutoGeneratedOrganization}, {@code isEmailDisabled}, {@code state}, {@code commonSettings},
     * {@code createdBy}) is ignored, not refused. Limits: the copied fields are not validated (a blank name is stored
     * as before); a slug is set afterwards with {@code PUT .../{orgId}/slug}; {@code OrganizationService.create}
     * itself still saves what its caller passes; a null request is handed on as null (the service answers INVALID_PARAMETER).
     */
    @Override
    public Mono<OrgView> create(Organization organization) {
        Organization toCreate = organization == null ? null : creationOf(organization);
        return sessionUserService.getVisitorId()
                .delayUntil(userId -> bizThresholdChecker.checkMaxOrgCount(userId))
                .delayUntil(__ -> checkIfSaasMode())
                .flatMap(userId -> organizationService.create(toCreate, userId, false))
                .map(OrgView::new);
    }

    /** The organization to create from the request: the copied fields and a server gid (a null request stays null, as before). */
    private static Organization creationOf(Organization request) {
        Organization toCreate = new Organization();
        toCreate.setName(request.getName());
        toCreate.setContactName(request.getContactName());
        toCreate.setContactEmail(request.getContactEmail());
        toCreate.setContactPhoneNumber(request.getContactPhoneNumber());
        toCreate.setGid(com.github.f4b6a3.uuid.UuidCreator.getTimeOrderedEpoch().toString());
        return toCreate;
    }

    @Override
    public Mono<Boolean> update(String orgId, UpdateOrgRequest updateOrgRequest) {
        return checkVisitorAdminRole(orgId)
                .flatMap(orgMember -> {
                    Organization updateOrg = new Organization();
                    updateOrg.setName(updateOrgRequest.getOrgName());
                    updateOrg.setContactEmail(updateOrgRequest.getContactEmail());
                    updateOrg.setContactPhoneNumber(updateOrgRequest.getContactPhoneNumber());
                    updateOrg.setContactName(updateOrgRequest.getContactName());
                    updateOrg.setState(updateOrgRequest.getState());
                    return organizationService.update(orgId, updateOrg);
                });
    }

    @Override
    public Mono<OrganizationDomainCheckResult> checkOrganizationDomain() {
        if (!commonConfig.isCloud()) {
            return Mono.just(OrganizationDomainCheckResult.success());
        }
        return sessionUserService.getVisitor()
                .flatMap(this::doCheckOrganizationDomain);

    }

    private Mono<OrganizationDomainCheckResult> doCheckOrganizationDomain(User user) {
        if (user.isAnonymous()) {
            return Mono.just(OrganizationDomainCheckResult.success());
        }

        return sessionUserService.getVisitorOrgMemberCache()
                .zipWhen(orgMember -> organizationService.getById(orgMember.getOrgId()))
                .zipWith(UriUtils.getRefererDomainFromContext())
                .flatMap(tuple -> {
                    String userId = tuple.getT1().getT1().getUserId();
                    Organization userCurrentOrg = tuple.getT1().getT2();
                    String currentRequestDomain = tuple.getT2();
                    String currentOrgDomain = Optional.ofNullable(userCurrentOrg.getOrganizationDomain())
                            .map(OrganizationDomain::getDomain)
                            .orElse(commonConfig.getDomain().getDefaultValue());
                    if (currentOrgDomain.equals("skipCheck")) {
                        return Mono.just(OrganizationDomainCheckResult.success());
                    }
                    // domain matches with org
                    if (currentRequestDomain.equalsIgnoreCase(currentOrgDomain)) {
                        return Mono.just(OrganizationDomainCheckResult.success());
                    }
                    // domain do not match with org
                    return dealWithMismatchDomain(currentRequestDomain, userId, currentOrgDomain);
                })
                .defaultIfEmpty(OrganizationDomainCheckResult.success());
    }

    private Mono<OrganizationDomainCheckResult> dealWithMismatchDomain(String requestDomain, String userId, String currentOrgDomain) {
        return organizationService.getByDomain()
                .flatMap(requestDomainOrg -> dealWithOrganizationDomain(userId, currentOrgDomain, requestDomainOrg))
                .defaultIfEmpty(OrganizationDomainCheckResult.redirect(currentOrgDomain));
    }

    private Mono<OrganizationDomainCheckResult> dealWithOrganizationDomain(String userId, String currentOrgDomain, Organization requestDomainOrg) {
        return orgMemberService.getOrgMember(requestDomainOrg.getId(), userId)
                .flatMap(orgMember -> Mono.just(OrganizationDomainCheckResult.redirect(currentOrgDomain)))
                .defaultIfEmpty(OrganizationDomainCheckResult.bind());
    }

    /**
     * The organization's common settings for a member of it: an admin ({@code ADMIN} or {@code SUPER_ADMIN}), who writes them,
     * gets all of them; any other member gets {@link OrganizationCommonSettings#sanitized()}, without the npm registry
     * credentials and the password-reset template; a visitor who is not a member is NOT_AUTHORIZED. Limit: an admin still
     * receives the credentials in plain.
     */
    @Override
    public Mono<OrganizationCommonSettings> getOrgCommonSettings(String orgId) {
        return visitorOrgMember(orgId)
                .switchIfEmpty(deferredError(BizError.NOT_AUTHORIZED, "NOT_AUTHORIZED"))
                .flatMap(member -> organizationService.getActiveByObjectId(orgId)
                        .map(org -> isAdmin(member) ? org.getCommonSettings() : org.getCommonSettings().sanitized()));
    }

    @Override
    public Mono<Boolean> updateOrgCommonSettings(String orgId, String key, Object value) {
        return checkVisitorAdminRole(orgId)
                .flatMap(__ -> organizationService.updateCommonSettings(orgId, key, value));
    }

    @Override
    public Mono<Boolean> tryAddUserToOrgAndSwitchOrg(String orgId, String userId) {
        return orgMemberService.tryAddOrgMember(orgId, userId, MemberRole.MEMBER)
                .then(switchCurrentOrganizationTo(orgId));
    }

    @Override
    public Mono<ConfigView> getOrganizationConfigs(String orgId) {
        return authenticationService.findAllAuthConfigs(orgId,true)
                .map(FindAuthConfig::authConfig)
                .collectList()
                .zipWith(organizationService.getByDomain().hasElement())
                .map(tuple -> {
                    List<AbstractAuthConfig> authConfigs = tuple.getT1();
                    Boolean hasSelfDomain = tuple.getT2();
                    return ConfigView.builder()
                            .authConfigs(authConfigs)
                            .isCloudHosting(commonConfig.isCloud())
                            .workspaceMode(commonConfig.getWorkspace().getMode())
                            .selfDomain(hasSelfDomain)
                            .cookieName(commonConfig.getCookieName())
                            .build();
                });
    }

    @Override
    public Mono<Long> getApiUsageCount(String orgId, Boolean lastMonthOnly) {
        return checkVisitorAdminRole(orgId)
                .flatMap(orgMember -> serverLogService.getApiUsageCount(orgId, lastMonthOnly));
    }

    private Mono<Void> checkIfSaasMode() {
        return Mono.defer(() -> {
            if (commonConfig.getWorkspace().getMode() == WorkspaceMode.ENTERPRISE) {
                return Mono.error(new BizException(UNSUPPORTED_OPERATION, BAD_REQUEST));
            }
            return Mono.empty();
        });
    }
}