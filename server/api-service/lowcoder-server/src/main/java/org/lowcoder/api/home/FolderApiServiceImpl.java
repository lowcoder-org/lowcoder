package org.lowcoder.api.home;

import com.github.f4b6a3.uuid.UuidCreator;
import jakarta.annotation.Nonnull;
import jakarta.annotation.Nullable;
import lombok.RequiredArgsConstructor;
import org.apache.commons.collections4.CollectionUtils;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.Strings;
import org.lowcoder.api.application.view.ApplicationInfoView;
import org.lowcoder.api.application.view.ApplicationPermissionView;
import org.lowcoder.api.permission.PermissionHelper;
import org.lowcoder.api.permission.view.PermissionItemView;
import org.lowcoder.api.usermanagement.OrgDevChecker;
import org.lowcoder.domain.application.model.ApplicationStatus;
import org.lowcoder.domain.application.model.ApplicationType;
import org.lowcoder.domain.folder.model.Folder;
import org.lowcoder.domain.folder.model.FolderElement;
import org.lowcoder.domain.folder.service.*;
import org.lowcoder.domain.group.service.GroupService;
import org.lowcoder.domain.interaction.UserFolderInteraction;
import org.lowcoder.domain.interaction.UserFolderInteractionService;
import org.lowcoder.domain.organization.model.OrgMember;
import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.service.OrganizationService;
import org.lowcoder.domain.organization.service.OrgMemberService;
import org.lowcoder.domain.permission.model.ResourceAction;
import org.lowcoder.domain.permission.model.ResourcePermission;
import org.lowcoder.domain.permission.model.ResourceRole;
import org.lowcoder.domain.permission.model.ResourceType;
import org.lowcoder.domain.permission.service.ResourcePermissionService;
import org.lowcoder.domain.user.model.User;
import org.lowcoder.domain.user.service.UserService;
import org.lowcoder.infra.util.FluxHelper;
import org.lowcoder.sdk.constants.FieldName;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.function.ToLongFunction;

import static org.apache.commons.collections4.CollectionUtils.isNotEmpty;
import static org.lowcoder.infra.util.MonoUtils.emptyIfNull;
import static org.lowcoder.sdk.exception.BizError.*;
import static org.lowcoder.sdk.util.ExceptionUtils.deferredError;
import static org.lowcoder.sdk.util.ExceptionUtils.ofError;

@RequiredArgsConstructor
@Service
public class FolderApiServiceImpl implements FolderApiService {

    private static final String INVALID_PARAMETER_KEY = "INVALID_PARAMETER";
    private static final String NOT_AUTHORIZED_KEY = "NOT_AUTHORIZED";

    private static final Comparator<Node<ApplicationInfoView, FolderInfoView>> DEFAULT_COMPARATOR =
            // compare by last view time reversed.
            Comparator.comparingLong((ToLongFunction<Node<ApplicationInfoView, FolderInfoView>>) node -> {
                        if (node instanceof ElementNode<ApplicationInfoView, FolderInfoView> elementNode) {
                            return elementNode.getSelf().getLastViewTime();
                        }
                        return ((FolderNode<ApplicationInfoView, FolderInfoView>) node).getSelf().getLastViewTime();
                    })
                    .reversed()
                    // compare by name.
                    .thenComparing(node -> {
                        if (node instanceof ElementNode<ApplicationInfoView, FolderInfoView> elementNode) {
                            return elementNode.getSelf().getName();
                        }
                        return ((FolderNode<ApplicationInfoView, FolderInfoView>) node).getSelf().getName();
                    });

    private final FolderService folderService;
    private final SessionUserService sessionUserService;
    private final OrgDevChecker orgDevChecker;
    @Lazy
    private final UserHomeApiService userHomeApiService;
    private final FolderElementRelationService folderElementRelationService;
    private final ResourcePermissionService resourcePermissionService;
    private final PermissionHelper permissionHelper;
    private final GroupService groupService;
    private final UserService userService;
    private final OrganizationService organizationService;
    private final UserFolderInteractionService userFolderInteractionService;
    private final OrgMemberService orgMemberService;

    /**
     * Creates a new folder in the visitor's organization. Its id and gid are always the server's: an id in the request body
     * is ignored, since saving an entity that carries an id replaces the folder with that id, whichever organization owns it.
     */
    @Override
    public Mono<FolderInfoView> create(Folder folder) {
        if (StringUtils.isBlank(folder.getName())) {
            return Mono.error(new BizException(BizError.INVALID_PARAMETER, "FOLDER_NAME_EMPTY"));
        }
        folder.setId(null);
        folder.setGid(UuidCreator.getTimeOrderedEpoch().toString());
        return orgDevChecker.checkCurrentOrgDev()
                .then(sessionUserService.getVisitorOrgMemberCache())
                .delayUntil(orgMember -> {
                    if (StringUtils.isBlank(folder.getParentFolderId())) {
                        return Mono.empty();
                    }
                    return checkFolderExist(folder.getParentFolderId())
                            .flatMap(parent -> checkFolderCurrentOrg(parent, orgMember.getOrgId()));
                })
                .delayUntil(orgMember -> checkFolderNameUnique(folder.getParentFolderId(), folder.getName(), orgMember.getOrgId(), null))
                .flatMap(orgMember -> {
                    folder.setOrganizationId(orgMember.getOrgId());
                    folder.setCreatedBy(orgMember.getUserId());
                    return folderService.create(folder);
                })
                .flatMap(f -> buildFolderInfoView(f, true, true));
    }

    @Override
    public Mono<Folder> checkFolderExist(String folderId) {
        return folderService.findById(folderId)
                .switchIfEmpty(Mono.defer(() -> Mono.error(new BizException(FOLDER_NOT_EXIST, "FOLDER_NOT_EXIST", folderId))));
    }

    @Override
    public Mono<Void> checkFolderCurrentOrg(Folder folder, String currentOrgId) {
        if (currentOrgId.equals(folder.getOrganizationId())) {
            return Mono.empty();
        }
        return Mono.error(new BizException(FOLDER_NOT_EXIST, "FOLDER_NOT_EXIST", folder.getId()));
    }

    /**
     * @param excludedFolderId the folder being renamed, so that keeping its current name is not a conflict; null when creating
     */
    private Mono<Void> checkFolderNameUnique(@Nullable String parentFolderId, String name, String orgId, @Nullable String excludedFolderId) {
        return folderService.findByOrganizationId(orgId)
                .filter(folder -> Strings.CS.equals(parentFolderId, folder.getParentFolderId()))
                .filter(folder -> !Strings.CS.equals(excludedFolderId, folder.getId()))
                .map(Folder::getName)
                .collectList()
                .flatMap(list -> {
                    if (list.contains(name)) {
                        return Mono.error(new BizException(BizError.FOLDER_NAME_CONFLICT, "FOLDER_NAME_CONFLICT"));
                    }
                    return Mono.empty();
                });
    }

    /**
     * only org admin and folder creator can delete a folder, when folder is deleted,
     * all sub folders will be deleted, all sub files will be moved to root folder
     */
    @Override
    public Mono<Folder> delete(@Nonnull String folderId) {
        // a blank id names the root of the tree (Tree.get), so the delete would take every folder of the org (BF-158)
        if (StringUtils.isBlank(folderId)) {
            return Mono.error(new BizException(INVALID_PARAMETER, INVALID_PARAMETER_KEY, FieldName.ID));
        }
        return checkManagePermission(folderId)
                .flatMap(orgMember -> buildFolderTree(orgMember.getOrgId()))
                .flatMap(tree -> {
                    FolderNode<Object, Folder> folderNode = tree.get(folderId);
                    if (folderNode == null) {
                        return Mono.error(new BizException(FOLDER_NOT_EXIST, "FOLDER_NOT_EXIST", folderId));
                    }
                    @SuppressWarnings("ConstantConditions")
                    List<String> folderIds = folderNode.getAllFolderChildren().stream().map(Folder::getId).toList();
                    List<String> all = new ArrayList<>(folderIds);
                    all.add(folderId);

                    return folderService.deleteAllById(all)
                            .then(removePermissions(folderId))
                            .then(folderElementRelationService.deleteByFolderIds(all))
                            .thenReturn(folderNode.getSelf());
                });
    }

    private Mono<Void> removePermissions(String folderId) {
        return resourcePermissionService.getByResourceTypeAndResourceId(ResourceType.FOLDER, folderId)
                .flatMapIterable(Function.identity())
                .flatMap(resourcePermission -> resourcePermissionService.removeById(resourcePermission.getId()))
                .then();
    }

    @Override
    public Mono<FolderInfoView> update(Folder folder) {
        Folder newFolder = new Folder();
        newFolder.setName(folder.getName());
        newFolder.setTitle(folder.getTitle());
        newFolder.setType(folder.getType());
        newFolder.setCategory(folder.getCategory());
        newFolder.setDescription(folder.getDescription());
        newFolder.setImage(folder.getImage());
        return checkManagePermissionInCurrentOrg(folder.getId())
                .flatMap(orgMember -> checkFolderExist(folder.getId())
                        .flatMap(existing -> checkFolderNameUnique(existing.getParentFolderId(), folder.getName(),
                                orgMember.getOrgId(), existing.getId())))
                .then(folderService.updateById(folder.getId(), newFolder))
                .then(folderService.findById(folder.getId()))
                .flatMap(f -> buildFolderInfoView(f, true, true));
    }

    /**
     * @param targetFolderId null means root folder
     */
    @Override
    public Mono<Void> move(String applicationLikeId, @Nullable String targetFolderId) {
        return sessionUserService.getVisitorId()
                // check permissions
                .delayUntil(userId -> resourcePermissionService.checkResourcePermissionWithError(userId, applicationLikeId,
                        ResourceAction.MANAGE_APPLICATIONS))
                // remove old relations
                .then(folderElementRelationService.deleteByElementId(applicationLikeId))
                .flatMap(b -> {
                    if (StringUtils.isBlank(targetFolderId)) {
                        return Mono.empty();
                    }
                    return folderElementRelationService.create(targetFolderId, applicationLikeId);
                })
                .then();
    }

    /**
     * @param targetFolderId null means root folder
     */
    @Override
    public Mono<Void> moveBundle(String bundleId, @Nullable String targetFolderId) {
        return sessionUserService.getVisitorId()
                // check permissions
                .delayUntil(userId -> resourcePermissionService.checkResourcePermissionWithError(userId, bundleId,
                        ResourceAction.MANAGE_BUNDLES))
                // remove old relations
                .then(folderElementRelationService.deleteByElementId(bundleId))
                .flatMap(b -> {
                    if (StringUtils.isBlank(targetFolderId)) {
                        return Mono.empty();
                    }
                    return folderElementRelationService.create(targetFolderId, bundleId);
                })
                .then();
    }

    @Override
    public Mono<Void> upsertLastViewTime(@Nullable String folderId) {
        if (StringUtils.isBlank(folderId)) {
            return Mono.empty();
        }
        return sessionUserService.getVisitorId()
                .flatMap(userId -> userFolderInteractionService.upsert(userId, folderId, Instant.now()));
    }

    /**
     * get the sub elements of a folder or root.
     *
     * @return flux of {@link ApplicationInfoView} or {@link FolderInfoView}
     */
    @Override
    public Flux<?> getElements(@Nullable String folderId, @Nullable ApplicationType applicationType, @Nullable String name, @Nullable String category) {
        return getElements(folderId, applicationType, name, category, null);
    }

    @Override
    public Flux<?> getElements(@Nullable String folderId, @Nullable ApplicationType applicationType, @Nullable String name, @Nullable String category,
                               @Nullable AppListSort sort) {
        return buildApplicationInfoViewTree(applicationType, name, category, folderId)
                .flatMap(tree -> {
                    FolderNode<ApplicationInfoView, FolderInfoView> folderNode = tree.get(folderId);
                    if (folderNode == null) {
                        return Mono.error(new BizException(FOLDER_NOT_EXIST, "FOLDER_NOT_EXIST", folderId));
                    }
                    return Mono.just(folderNode);
                })
                .zipWith(Mono.zip(sessionUserService.getVisitorOrgMemberCache(), orgDevChecker.isCurrentOrgDev()))
                .doOnNext(tuple -> {
                    FolderNode<ApplicationInfoView, FolderInfoView> node = tuple.getT1();
                    boolean devOrAdmin = tuple.getT2().getT2();
                    // father folder's visibility depends on child nodes
                    node.postOrderIterate(n -> {
                        if (n instanceof FolderNode<ApplicationInfoView, FolderInfoView> folderNode) {
                            FolderInfoView folderInfoView = folderNode.getSelf();
                            if (folderInfoView == null) {
                                return;
                            }
                            List<FolderInfoView> folderInfoViews = folderNode.getFolderChildren().stream().filter(FolderInfoView::isVisible).toList();
                            folderInfoView.setSubFolders(folderInfoViews);
                            folderInfoView.setSubApplications(folderNode.getElementChildren());
                            folderInfoView.setVisible(devOrAdmin || isNotEmpty(folderInfoViews) || isNotEmpty(folderInfoView.getSubApplications()));
                        }
                    });
                })
                .flatMapIterable(tuple -> {
                    List<Object> views = tuple.getT1().getChildren().stream().map(FolderApiServiceImpl::viewOf).toList();
                    // only the listed elements are reordered, not the contents of the folders among them
                    return sort == null ? views : sort.sorted(views);
                });
    }

    private static Object viewOf(Node<ApplicationInfoView, FolderInfoView> node) {
        if (node instanceof ElementNode<ApplicationInfoView, FolderInfoView> elementNode) {
            return elementNode.getSelf();
        }
        return ((FolderNode<ApplicationInfoView, FolderInfoView>) node).getSelf();
    }

    private Mono<Tree<Object, Folder>> buildFolderTree(String orgId) {
        return folderService.findByOrganizationId(orgId)
                .collectList()
                .map(folders -> new Tree<>(folders, Folder::getId, Folder::getParentFolderId, Collections.emptyList(), null, null));
    }

    private Mono<Tree<ApplicationInfoView, FolderInfoView>> buildApplicationInfoViewTree(@Nullable ApplicationType applicationType, @Nullable String name, @Nullable String category, @Nullable String folderId) {

        Mono<OrgMember> orgMemberMono = sessionUserService.getVisitorOrgMemberCache()
                .cache();

        Flux<ApplicationInfoView> applicationInfoViewFlux =
                userHomeApiService.getAllAuthorisedApplications4CurrentOrgMember(applicationType, ApplicationStatus.NORMAL, false, name, category,
                                AppListNameMatch.NAME_OR_PLAIN_TITLE)
                        .cache();

        Mono<Map<String, String>> application2FolderMapMono = applicationInfoViewFlux
                .map(ApplicationInfoView::getApplicationId)
                .collectList()
                .flatMapMany(applicationIds -> folderElementRelationService.getByElementIds(applicationIds))
                .collectMap(FolderElement::elementId, FolderElement::folderId);

        Flux<Folder> folderFlux = FluxHelper.cacheCompletely(orgMemberMono.flatMapMany(orgMember -> folderService.findByOrganizationId(orgMember.getOrgId()))
                .filter(folder -> name == null || Strings.CI.contains(folder.getName(), name)
                        || Strings.CI.contains(folder.getType(), name)
                        || Strings.CI.contains(folder.getDescription(), name)
                        || Strings.CI.contains(folder.getId(), folderId)));

        Mono<Map<String, Instant>> folderId2LastViewTimeMapMono = orgMemberMono
                .flatMapMany(orgMember -> userFolderInteractionService.findByUserId(orgMember.getUserId()))
                .collectMap(UserFolderInteraction::folderId, UserFolderInteraction::lastViewTime)
                .cache();

        Mono<Map<String, User>> userMapMono = folderFlux
                .flatMap(folder -> emptyIfNull(folder.getCreatedBy()))
                .collectList()
                .flatMap(list -> userService.getByIds(list))
                .cache();

        Flux<FolderInfoView> folderInfoViewFlux = folderFlux
                .flatMap(folder -> Mono.zip(orgMemberMono, userMapMono, folderId2LastViewTimeMapMono)
                        .map(tuple -> {
                            OrgMember orgMember = tuple.getT1();
                            Map<String, User> userMap = tuple.getT2();
                            Map<String, Instant> folderId2LastViewTimeMap = tuple.getT3();
                            User creator = userMap.get(folder.getCreatedBy());
                            return FolderInfoView.builder()
                                    .orgId(orgMember.getOrgId())
                                    .folderId(folder.getId())
                                    .folderGid(folder.getGid())
                                    .parentFolderId(folder.getParentFolderId())
                                    .parentFolderGid(folder.getParentFolderGid())
                                    .name(folder.getName())
                                    .createAt(folder.getCreatedAt().toEpochMilli())
                                    .createBy(creator == null ? null : creator.getName())
                                    .isManageable(canManage(orgMember, folder))
                                    .createTime(folder.getCreatedAt())
                                    .lastViewTime(folderId2LastViewTimeMap.get(folder.getId()))
                                    .build();
                        }));

        return Mono.zip(applicationInfoViewFlux.collectList(),
                        application2FolderMapMono,
                        folderInfoViewFlux.collectList())
                .map(tuple -> {
                    List<ApplicationInfoView> applicationInfoViews = tuple.getT1();
                    Map<String, String> application2FolderMap = tuple.getT2();
                    List<FolderInfoView> folderInfoViews = tuple.getT3();
                    return new Tree<>(folderInfoViews,
                            FolderInfoView::getFolderId,
                            FolderInfoView::getParentFolderId,
                            applicationInfoViews,
                            application -> application2FolderMap.get(application.getApplicationId()),
                            DEFAULT_COMPARATOR);
                });
    }

    /**
     * only org admin and folder creator has manage permissions
     */
    private Mono<OrgMember> checkManagePermission(String folderId) {
        return sessionUserService.getVisitorOrgMemberCache()
                .flatMap(orgMember -> {
                    if (isOrgAdmin(orgMember)) {
                        return Mono.just(orgMember);
                    }
                    return isCreator(folderId)
                            .flatMap(isCreator -> isCreator ? Mono.just(orgMember)
                                                            : ofError(FOLDER_OPERATE_NO_PERMISSION, "FOLDER_OPERATE_NO_PERMISSION"));
                });
    }

    /**
     * The {@code manageable} flag of a listed folder: an organization admin, a super admin or the folder's creator, compared
     * by user id (BF-036: the listing compared the visitor's id with {@code FolderInfoView.createBy}, the creator's display
     * name, so a non-admin creator never got the flag). The same rule as {@link #checkManagePermission}, which decides each
     * operation; the flag only drives what the client offers.
     */
    private static boolean canManage(OrgMember orgMember, Folder folder) {
        return isOrgAdmin(orgMember) || orgMember.getUserId().equals(folder.getCreatedBy());
    }

    /** An organization admin or a super admin manages every folder of the organization. */
    private static boolean isOrgAdmin(OrgMember orgMember) {
        return orgMember.isAdmin() || orgMember.isSuperAdmin();
    }

    private Mono<Boolean> isCreator(String folderId) {
        return folderService.findById(folderId)
                .flatMap(folder -> sessionUserService.getVisitorId().map(s -> s.equals(folder.getCreatedBy())));
    }

    /**
     * {@code checkManagePermission} passes any ADMIN/SUPER_ADMIN of the visitor's CURRENT
     * org for ANY folder id, whichever org owns it -- this additive check compares the folder's own
     * {@code organizationId} against the visitor's current org first, so a folder of another workspace is refused
     * with {@code FOLDER_OPERATE_NO_PERMISSION} regardless of the visitor's role, before any admin/creator rule is
     * even considered. Used ONLY by {@link #update}, {@link #grantPermission}, {@link #updatePermission} and
     * {@link #removePermission} -- deliberately NOT by {@link #delete}, whose tree lookup (built from the current
     * org's own folders) already scopes it to the current org, and which has its own pinned behaviour for an admin
     * (never looks the folder up) and for a non-admin on an unknown id (completes empty, not an error) that a
     * shared rewrite would break. A blank id falls back to the old, unchanged {@link #checkManagePermission} exactly
     * (BF-159: {@code updatePermission}/{@code removePermission} with a null folder id must still be refused by
     * {@code checkPermissionResource}'s own foreign-permission check, not by an eager {@code FOLDER_NOT_EXIST} from
     * this method's new lookup).
     */
    private Mono<OrgMember> checkManagePermissionInCurrentOrg(String folderId) {
        if (StringUtils.isBlank(folderId)) {
            return checkManagePermission(folderId);
        }
        return sessionUserService.getVisitorOrgMemberCache()
                .zipWith(checkFolderExist(folderId))
                .flatMap(tuple -> {
                    OrgMember orgMember = tuple.getT1();
                    Folder folder = tuple.getT2();
                    if (!orgMember.getOrgId().equals(folder.getOrganizationId())) {
                        return ofError(FOLDER_OPERATE_NO_PERMISSION, "FOLDER_OPERATE_NO_PERMISSION");
                    }
                    if (isOrgAdmin(orgMember) || orgMember.getUserId().equals(folder.getCreatedBy())) {
                        return Mono.just(orgMember);
                    }
                    return ofError(FOLDER_OPERATE_NO_PERMISSION, "FOLDER_OPERATE_NO_PERMISSION");
                });
    }

    @Override
    public Mono<Void> grantPermission(String folderId, Set<String> userIds, Set<String> groupIds, ResourceRole role) {
        if (CollectionUtils.isEmpty(userIds) && CollectionUtils.isEmpty(groupIds)) {
            return Mono.empty();
        }
        return Mono.from(checkManagePermissionInCurrentOrg(folderId))
                .then(checkFolderExist(folderId))
                .then(Mono.defer(() -> resourcePermissionService.insertBatchPermission(ResourceType.FOLDER, folderId, userIds, groupIds, role)))
                .then();
    }

    @Override
    public Mono<Void> updatePermission(String folderId, String permissionId, ResourceRole role) {
        return Mono.from(checkManagePermissionInCurrentOrg(folderId))
                .then(checkPermissionResource(permissionId, folderId))
                .then(resourcePermissionService.updateRoleById(permissionId, role))
                .then();
    }

    @Override
    public Mono<Void> removePermission(String folderId, String permissionId) {
        return Mono.from(checkManagePermissionInCurrentOrg(folderId))
                .then(checkPermissionResource(permissionId, folderId))
                .then(resourcePermissionService.removeById(permissionId))
                .then();
    }

    private Mono<Void> checkPermissionResource(String permissionId, String folderId) {
        return resourcePermissionService.getById(permissionId)
                .switchIfEmpty(Mono.defer(() -> Mono.error(new BizException(ILLEGAL_FOLDER_PERMISSION_ID, "PERMISSION_NOT_EXIST"))))
                .flatMap(resourcePermission -> {
                    if (!Strings.CS.equals(folderId, resourcePermission.getResourceId())) {
                        return Mono.error(new BizException(ILLEGAL_FOLDER_PERMISSION_ID, "NO_PERMISSION_TO_OPERATE_FOLDER"));
                    }
                    return Mono.empty();
                })
                .then();
    }

    /**
     * The permission list of a folder (its user and group rows, its creator id and its workspace's name), for a member of
     * the folder's workspace in any role, whichever workspace is current (D-8: any signed-in user read any folder's list).
     * A visitor who is not a member of that workspace, or no visitor, gets NOT_AUTHORIZED, and no permission row, user,
     * group or workspace is read before the check passes. App and bundle create call this for the folder they create in,
     * after checking that the visitor is a member of the folder's workspace, so they pass. Limits: the folder is looked up
     * first and its lookup error passes through unchanged (an object id no folder has is NO_RESOURCE_FOUND from
     * {@link FolderServiceImpl#findById}; the controller answers a gid no folder has with FOLDER_NOT_EXIST before this
     * method runs, BF-158), so an outsider can still tell an existing folder from an unknown one; the rows are read by the
     * id passed in, as before; the membership query runs for every caller, its timing is not equalized.
     */
    @Override
    public Mono<ApplicationPermissionView> getPermissions(String folderId) {
        return folderService.findById(folderId)
                .flatMap(folder -> requireMemberOfFolderOrg(folder)
                        .then(Mono.defer(() -> buildPermissionView(folderId, folder))));
    }

    private Mono<OrgMember> requireMemberOfFolderOrg(Folder folder) {
        return sessionUserService.getVisitorId()
                .flatMap(visitorId -> orgMemberService.getOrgMember(folder.getOrganizationId(), visitorId))
                .switchIfEmpty(deferredError(NOT_AUTHORIZED, NOT_AUTHORIZED_KEY));
    }

    private Mono<ApplicationPermissionView> buildPermissionView(String folderId, Folder folder) {
        Mono<List<ResourcePermission>> folderPermissions =
                resourcePermissionService.getByResourceTypeAndResourceId(ResourceType.FOLDER, folderId).cache();

        Mono<List<PermissionItemView>> groupPermissionPairsMono = folderPermissions
                .flatMap(permissionHelper::getGroupPermissions);

        Mono<List<PermissionItemView>> userPermissionPairsMono = folderPermissions
                .flatMap(permissionHelper::getUserPermissions);

        Mono<Organization> orgMono = organizationService.getById(folder.getOrganizationId());
        return Mono.zip(groupPermissionPairsMono, userPermissionPairsMono, orgMono)
                .map(tuple -> {
                    List<PermissionItemView> groupPermissionPairs = tuple.getT1();
                    List<PermissionItemView> userPermissionPairs = tuple.getT2();
                    Organization organization = tuple.getT3();
                    return ApplicationPermissionView.builder()
                            .groupPermissions(groupPermissionPairs)
                            .userPermissions(userPermissionPairs)
                            .creatorId(folder.getCreatedBy())
                            .orgName(organization.getName())
                            .build();
                });
    }

    @Override
    public Mono<FolderInfoView> buildFolderInfoView(Folder folder, boolean visible, boolean manageable) {
        return userService.findById(folder.getCreatedBy())
                .map(user -> FolderInfoView.builder()
                        .orgId(folder.getOrganizationId())
                        .folderId(folder.getId())
                        .folderGid(folder.getGid())
                        .parentFolderId(folder.getParentFolderId())
                        .name(folder.getName())
                        .description(folder.getDescription())
                        .category(folder.getCategory())
                        .type(folder.getType())
                        .image(folder.getImage())
                        .createAt(folder.getCreatedAt() == null ? 0 : folder.getCreatedAt().toEpochMilli())
                        .createBy(user.getName())
                        .createTime(folder.getCreatedAt())
                        .isVisible(visible)
                        .isManageable(manageable)
                        .build());
    }
}
