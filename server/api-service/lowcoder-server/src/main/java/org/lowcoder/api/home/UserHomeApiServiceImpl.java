package org.lowcoder.api.home;

import jakarta.annotation.Nullable;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.BooleanUtils;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.Strings;
import org.lowcoder.api.application.view.ApplicationInfoView;
import org.lowcoder.api.application.view.MarketplaceApplicationInfoView;
import org.lowcoder.api.bundle.view.BundleInfoView;
import org.lowcoder.api.bundle.view.MarketplaceBundleInfoView;
import org.lowcoder.api.usermanagement.OrgDevChecker;
import org.lowcoder.api.usermanagement.view.OrgAndVisitorRoleView;
import org.lowcoder.api.usermanagement.view.UserProfileView;
import org.lowcoder.domain.application.model.Application;
import org.lowcoder.domain.application.model.ApplicationVersion;
import org.lowcoder.domain.application.model.ApplicationStatus;
import org.lowcoder.domain.application.model.ApplicationType;
import org.lowcoder.domain.application.service.ApplicationRecordService;
import org.lowcoder.domain.application.service.ApplicationService;
import org.lowcoder.domain.bundle.model.Bundle;
import org.lowcoder.domain.bundle.model.BundleElement;
import org.lowcoder.domain.bundle.model.BundleStatus;
import org.lowcoder.domain.bundle.service.BundleElementRelationServiceImpl;
import org.lowcoder.domain.bundle.service.BundleService;
import org.lowcoder.domain.folder.service.FolderElementRelationService;
import org.lowcoder.domain.interaction.UserApplicationInteraction;
import org.lowcoder.domain.interaction.UserApplicationInteractionService;
import org.lowcoder.domain.organization.model.OrgMember;
import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.service.OrgMemberService;
import org.lowcoder.domain.organization.service.OrganizationService;
import org.lowcoder.domain.permission.model.ResourcePermission;
import org.lowcoder.domain.permission.model.ResourceRole;
import org.lowcoder.domain.permission.service.ResourcePermissionService;
import org.lowcoder.domain.user.model.User;
import org.lowcoder.domain.user.model.UserStatus;
import org.lowcoder.domain.user.service.UserService;
import org.lowcoder.domain.user.service.UserStatusService;
import org.lowcoder.infra.util.FluxHelper;
import org.lowcoder.infra.util.NetworkUtils;
import org.lowcoder.infra.util.TupleUtils;
import org.lowcoder.sdk.config.CommonConfig;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

import static java.util.Objects.isNull;
import static org.lowcoder.domain.permission.model.ResourceAction.READ_APPLICATIONS;
import static org.lowcoder.domain.permission.model.ResourceAction.READ_BUNDLES;
import static org.lowcoder.domain.user.constant.UserStatusType.HAS_SHOW_NEW_USER_GUIDANCE;
import static org.lowcoder.infra.util.MonoUtils.emptyIfNull;
import static org.lowcoder.sdk.util.StreamUtils.collectList;


@RequiredArgsConstructor
@Component
public class UserHomeApiServiceImpl implements UserHomeApiService {

    private static final String DSL_SETTINGS = "settings";
    private static final String SETTING_TITLE = "title";
    private static final String SETTING_CATEGORY = "category";
    private static final String SETTING_DESCRIPTION = "description";
    private static final String SETTING_ICON = "icon";
    /** The organization name of a listing entry whose organization no longer exists (BF-034). */
    private static final String UNKNOWN_ORG_NAME = "";

    private final SessionUserService sessionUserService;
    private final OrganizationService organizationService;
    private final OrgMemberService orgMemberService;
    private final ApplicationService applicationService;
    private final ResourcePermissionService resourcePermissionService;
    private final UserService userService;
    private final UserStatusService userStatusService;
    private final OrgDevChecker orgDevChecker;
    private final FolderApiService folderApiService;
    private final UserApplicationInteractionService userApplicationInteractionService;
    private final CommonConfig config;
    private final BundleElementRelationServiceImpl bundleElementRelationServiceImpl;
    private final BundleService bundleService;
    private final ApplicationRecordService applicationRecordService;
    private final FolderElementRelationService folderElementRelationService;

    @Override
    public Mono<UserProfileView> buildUserProfileView(User user, ServerWebExchange exchange) {

        if (user.isAnonymous()) {
            return Mono.just(UserProfileView.builder()
                    .isAnonymous(true)
                    .username(user.getName())
                    .ip(NetworkUtils.getRemoteIp(exchange))
                    .build()
            );
        }

        Mono<UserStatus> userStatusMono = userStatusService.findByUserId(user.getId());

        return Mono.zip(userStatusMono, orgMemberService.getUserOrgMemberInfo(user.getId()))
                .flatMap(tuple -> {
                    UserStatus userStatus = tuple.getT1();
                    OrgMember currentOrgMember = tuple.getT2().currentOrgMember();
                    List<OrgMember> orgMembers = tuple.getT2().orgMembers();
                    List<String> orgIds = collectList(orgMembers, OrgMember::getOrgId);
                    Mono<List<OrgAndVisitorRoleView>> orgAndRolesMono = organizationService.getByIds(orgIds)
                            .collectMap(Organization::getId, Function.identity())
                            .map(map -> orgMembers.stream()
                                    .map(member -> {
                                        String orgId = member.getOrgId();
                                        Organization organization = map.get(orgId);
                                        if (organization == null) {
                                            return null;
                                        }
                                        return new OrgAndVisitorRoleView(organization, member.getRole().getValue());
                                    })
                                    .filter(Objects::nonNull)
                                    .collect(Collectors.toList()));

                    String currentOrgId = currentOrgMember.getOrgId();

                    return Mono.zip(orgAndRolesMono, orgDevChecker.isCurrentOrgDev())
                            .map(tuple2 -> {
                                List<OrgAndVisitorRoleView> orgAndRoles = tuple2.getT1();
                                orgAndRoles.forEach(orgAndRole -> orgAndRole.getOrg().setCommonSettings(orgAndRole.getOrg().getCommonSettings().sanitized()));
                                boolean isOrgDev = tuple2.getT2();
                                return UserProfileView.builder()
                                        .id(user.getId())
                                        .username(user.getName())
                                        .isAnonymous(user.isAnonymous())
                                        .uiLanguage(user.getUiLanguage())
                                        .avatarUrl(user.getAvatarUrl())
                                        .avatar(user.getAvatar())
                                        .connections(user.getConnections())
                                        .currentOrgId(currentOrgId)
                                        .orgAndRoles(orgAndRoles)
                                        .hasPassword(StringUtils.isNotBlank(user.getPassword()))
                                        .hasSetNickname(user.isHasSetNickname())
                                        .hasShownNewUserGuidance(hasShownNewUserGuidance(userStatus))
                                        // BF-132: a user stored without the flag is enabled, the User default
                                        .isEnabled(BooleanUtils.isNotFalse(user.getIsEnabled()))
                                        .userStatus(userStatus.getStatusMap())
                                        .isOrgDev(isOrgDev)
                                        .createdTimeMs(user.getCreatedAt().toEpochMilli())
                                        .ip(NetworkUtils.getRemoteIp(exchange))
                                        .build();
                            });
                });
    }

    /**
     * Whether the user was shown the new-user guidance: the {@code newUserGuidance} entry of the status map the profile
     * also carries, which the client sets through mark-status, or else the stored flag (UserStatus.getStatusMap).
     * BF-132: the profile's {@code hasShownNewUserGuidance} was never set, so it was always false.
     */
    private static boolean hasShownNewUserGuidance(UserStatus userStatus) {
        return Boolean.TRUE.equals(userStatus.getStatusMap().get(HAS_SHOW_NEW_USER_GUIDANCE.getValue()));
    }

    @Override
    public Mono<Boolean> markNewUserGuidanceShown(String userId) {
        return userStatusService.markNewUserGuidanceShown(userId);
    }

    @Override
    public Mono<UserHomepageView> getUserHomePageView(ApplicationType applicationType) {

        Mono<User> userMono = sessionUserService.getVisitor();

        Mono<String> currentOrgIdMono = sessionUserService.getVisitorOrgMemberCache()
                .map(OrgMember::getOrgId);

        return Mono.zip(userMono, currentOrgIdMono)
                .flatMap(tuple -> {
                    User user = tuple.getT1();
                    String currentOrgId = tuple.getT2();

                    UserHomepageView userHomepageVO = new UserHomepageView();
                    userHomepageVO.setUser(user);

                    if (StringUtils.isBlank(currentOrgId)) {
                        return Mono.just(userHomepageVO);
                    }

                    return organizationService.getById(currentOrgId)
                            .zipWith(folderApiService.getElements(null, applicationType, null, null).collectList())
                            .map(tuple2 -> {
                                Organization organization = tuple2.getT1();
                                organization.setCommonSettings(organization.getCommonSettings().sanitized());
                                userHomepageVO.setOrganization(organization);
                                return userHomepageVO;
                            });
                });
    }

    /** The name filter of an application list: without a text everything passes. */
    private Mono<Boolean> matchesName(Application application, @Nullable String name, AppListNameMatch nameMatch) {
        if (name == null) {
            return Mono.just(true);
        }
        boolean byName = Strings.CI.contains(application.getName(), name);
        // the title is read only when it can change the answer
        if (byName || nameMatch == AppListNameMatch.NAME) {
            return Mono.just(byName);
        }
        return application.getTitle(applicationRecordService)
                .map(title -> AppListSearch.matches(application.getName(), title, name))
                .defaultIfEmpty(false);
    }

    @Override
    public Flux<ApplicationInfoView> getAllAuthorisedApplications4CurrentOrgMember(@Nullable ApplicationType applicationType,
                                                                                   @Nullable ApplicationStatus applicationStatus, boolean withContainerSize, @Nullable String name, @Nullable String category) {
        return getAllAuthorisedApplications4CurrentOrgMember(applicationType, applicationStatus, withContainerSize, name, category,
                AppListNameMatch.NAME);
    }

    @Override
    public Flux<ApplicationInfoView> getAllAuthorisedApplications4CurrentOrgMember(@Nullable ApplicationType applicationType,
                                                                                   @Nullable ApplicationStatus applicationStatus, boolean withContainerSize, @Nullable String name, @Nullable String category,
                                                                                   AppListNameMatch nameMatch) {

        return sessionUserService.getVisitorOrgMemberCache()
                .flatMapMany(orgMember -> {
                    String visitorId = orgMember.getUserId();
                    String currentOrgId = orgMember.getOrgId();
                    // application flux
                    Flux<Application> applicationFlux = Flux.defer(() -> {
                                if (withContainerSize) {
                                    return applicationService.findByOrganizationIdWithDsl(currentOrgId);
                                }
                                return applicationService.findByOrganizationIdWithoutDsl(currentOrgId);
                            }).filterWhen(application -> matchesName(application, name, nameMatch))
                            .flatMap(application -> application.getCategory(applicationRecordService)
                                    .map(categoryValue -> Map.entry(application, categoryValue)))
                            .filter(entry -> (isNull(applicationType) || applicationType == ApplicationType.ALL || entry.getKey().getApplicationType() == applicationType.getValue())
                                    && (isNull(applicationStatus) || entry.getKey().getApplicationStatus() == applicationStatus)
                                    && (isNull(category) || Strings.CI.contains(entry.getValue(), category)))
                            .map(Map.Entry::getKey)
                            .cache()
                            .collectList()
                            .flatMapIterable(Function.identity());

                    // last view time
                    Mono<Map<String, Instant>> applicationLastViewTimeMapMono = userApplicationInteractionService.findByUserId(visitorId)
                            .collectMap(UserApplicationInteraction::applicationId, UserApplicationInteraction::lastViewTime)
                            .cache();

                    Mono<Map<String, ResourcePermission>> resourcePermissionMapMono = applicationFlux
                            .mapNotNull(Application::getId)
                            .collectList()
                            .flatMap(applicationIds -> resourcePermissionService.getMaxMatchingPermission(visitorId, applicationIds,
                                    READ_APPLICATIONS))
                            .cache();

                    // user map
                    Mono<Map<String, User>> userMapMono = applicationFlux
                            .flatMap(application -> emptyIfNull(application.getCreatedBy()))
                            .collectList()
                            .flatMap(userService::getByIds)
                            .cache();

                    return applicationFlux
                            .flatMap(application -> Mono.zip(Mono.just(application), resourcePermissionMapMono, userMapMono,
                                    applicationLastViewTimeMapMono))
                            .filter(tuple -> {
                                // filter by permission
                                Application application = tuple.getT1();
                                Map<String, ResourcePermission> resourcePermissionMap = tuple.getT2();
                                return resourcePermissionMap.containsKey(application.getId());
                            })
                            .flatMap(tuple -> {
                                // build view
                                Application application = tuple.getT1();
                                Map<String, ResourcePermission> resourcePermissionMap = tuple.getT2();
                                Map<String, User> userMap = tuple.getT3();
                                Map<String, Instant> applicationLastViewTimeMap = tuple.getT4();

                                return bundleElementRelationServiceImpl.getByElementIds(List.of(Objects.requireNonNull(application.getId())))
                                        .mapNotNull(BundleElement::position)
                                        .defaultIfEmpty(0L)
                                        .collectList()
                                        .flatMap(positions -> {
                                            long position = positions.isEmpty() ? 0 : positions.get(0);
                                            ResourceRole resourceRole = resourcePermissionMap.get(application.getId()).getResourceRole();
                                            return buildView(application, resourceRole, userMap, applicationLastViewTimeMap.get(application.getId()),
                                                    position, withContainerSize);
                                        });
                            });
                });
    }

    @Override
    public Flux<BundleInfoView> getAllAuthorisedBundles4CurrentOrgMember(@Nullable BundleStatus bundleStatus) {

        return sessionUserService.getVisitorOrgMemberCache()
                .flatMapMany(orgMember -> {
                    String visitorId = orgMember.getUserId();
                    String currentOrgId = orgMember.getOrgId();
                    // bundle flux
                    Flux<Bundle> bundleFlux = Flux.defer(() -> {
                                return bundleService.findByUserId(visitorId);
                            })
                            .filter(bundle -> isInWorkspace(bundle, currentOrgId))
                            .filter(bundle -> isNull(bundleStatus) || bundle.getBundleStatus() == bundleStatus)
                            .cache()
                            .collectList()
                            .flatMapIterable(Function.identity());

                    Mono<Map<String, ResourcePermission>> resourcePermissionMapMono = bundleFlux
                            .mapNotNull(Bundle::getId)
                            .collectList()
                            .flatMap(bundleIds -> resourcePermissionService.getMaxMatchingPermission(visitorId, bundleIds,
                                    READ_BUNDLES))
                            .cache();

                    // user map
                    Mono<Map<String, User>> userMapMono = bundleFlux
                            .flatMap(bundle -> emptyIfNull(bundle.getCreatedBy()))
                            .collectList()
                            .flatMap(userService::getByIds)
                            .cache();

                    return bundleFlux
                            .flatMap(bundle -> Mono.zip(Mono.just(bundle), resourcePermissionMapMono, userMapMono))
                            .filter(tuple -> {
                                // filter by permission
                                Bundle bundle = tuple.getT1();
                                Map<String, ResourcePermission> resourcePermissionMap = tuple.getT2();
                                return resourcePermissionMap.containsKey(bundle.getId());
                            })
                            .flatMap(tuple -> {
                                // build view
                                Bundle bundle = tuple.getT1();

                                BundleInfoView bundleInfoView = BundleInfoView.builder()
                                        .bundleId(bundle.getId())
                                        .bundleGid(bundle.getGid())
                                        .image(bundle.getImage())
                                        .name(bundle.getName())
                                        .title(bundle.getTitle())
                                        .category(bundle.getCategory())
                                        .description(bundle.getDescription())
                                        .publicToAll(bundle.getPublicToAll())
                                        .publicToMarketplace(bundle.getPublicToMarketplace())
                                        .agencyProfile(bundle.getAgencyProfile())
                                        .createTime(bundle.getCreatedAt())
                                        .createAt(bundle.getCreatedAt().toEpochMilli())
                                        .createBy(bundle.getCreatedBy())
                                        .agencyProfile(bundle.getAgencyProfile())
                                        .build();
                                return Mono.just(bundleInfoView);
                            });
                });
    }

    @Override
    public Flux<MarketplaceApplicationInfoView> getAllMarketplaceApplications(@Nullable ApplicationType applicationType) {

        return sessionUserService.isAnonymousUser()
                .flatMapMany(isAnonymousUser -> {

                    if(config.getMarketplace().isPrivateMode() && isAnonymousUser) {
                        return Mono.empty();
                    }

                    // application flux
                    Flux<Application> applicationFlux = FluxHelper.cacheCompletely(Flux.defer(applicationService::findAllMarketplaceApps)
                            .filter(application -> isNull(applicationType) || application.getApplicationType() == applicationType.getValue()));

                    // user map
                    Mono<Map<String, User>> userMapMono = applicationFlux
                            .flatMap(application -> emptyIfNull(application.getCreatedBy()))
                            .collectList()
                            .flatMap(userService::getByIds)
                            .cache();

                    // org map
                    Mono<Map<String, Organization>> orgMapMono = applicationFlux
                            .flatMap(application -> emptyIfNull(application.getOrganizationId()))
                            .collectList()
                            .flatMap(orgIds -> organizationService.getByIds(orgIds)
                                    .collectList()
                                    .map(it -> it.stream().collect(Collectors.toMap(Organization::getId, Function.identity())))
                            )
                            .cache();


                    return applicationFlux
                            .flatMap(application -> Mono.zip(Mono.justOrEmpty(application), userMapMono, orgMapMono))
                            .flatMap(tuple2 -> {
                                // build view
                                Application application = tuple2.getT1();
                                Map<String, User> userMap = tuple2.getT2();
                                Map<String, Organization> orgMap = tuple2.getT3();
                                MarketplaceApplicationInfoView marketplaceApplicationInfoView = MarketplaceApplicationInfoView.builder()
                                        .applicationId(application.getId())
                                        .name(application.getName())
                                        .applicationType(application.getApplicationType())
                                        .applicationStatus(application.getApplicationStatus())
                                        .orgId(application.getOrganizationId())
                                        .orgName(orgName(orgMap, application.getOrganizationId()))
                                        .creatorEmail(Optional.ofNullable(userMap.get(application.getCreatedBy()))
                                                .map(User::getName)
                                                .orElse(""))
                                        .createAt(Optional.ofNullable(application.getCreatedAt())
                                                .map(Instant::toEpochMilli)
                                                .orElse(0L))
                                        .createBy(application.getCreatedBy())
                                        .build();

                                // marketplace specific fields
                                return application.getPublishedApplicationDSL(applicationRecordService)
                                        .map(dsl -> {
                                            Object settingsObj = dsl.getOrDefault(DSL_SETTINGS, new HashMap<>());
                                            if (!(settingsObj instanceof Map)) {
                                                return new HashMap<String, Object>(); // fallback if not a map
                                            }
                                            return (Map<String, Object>) settingsObj;
                                        })
                                        .defaultIfEmpty(new HashMap<>())
                                        .map(settings -> {
                                            marketplaceApplicationInfoView.setTitle(Optional.ofNullable(settingText(settings, SETTING_TITLE))
                                                    .orElse(application.getName()));
                                            marketplaceApplicationInfoView.setCategory(settingText(settings, SETTING_CATEGORY));
                                            marketplaceApplicationInfoView.setDescription(settingText(settings, SETTING_DESCRIPTION));
                                            marketplaceApplicationInfoView.setImage(settingText(settings, SETTING_ICON));
                                            return marketplaceApplicationInfoView;
                                        });
                            });

                });
    }

    @Override
    public Flux<MarketplaceApplicationInfoView> getAllAgencyProfileApplications(@Nullable ApplicationType applicationType) {

        return sessionUserService.getVisitorOrgMemberCache()
                .flatMapMany(orgMember -> {
                    // application flux
                    Flux<Application> applicationFlux = FluxHelper.cacheCompletely(Flux.defer(applicationService::findAllAgencyProfileApps)
                            .filter(application -> isNull(applicationType) || application.getApplicationType() == applicationType.getValue()));

                    // user map
                    Mono<Map<String, User>> userMapMono = applicationFlux
                            .flatMap(application -> emptyIfNull(application.getCreatedBy()))
                            .collectList()
                            .flatMap(userService::getByIds)
                            .cache();

                    // org map
                    Mono<Map<String, Organization>> orgMapMono = applicationFlux
                            .flatMap(application -> emptyIfNull(application.getOrganizationId()))
                            .collectList()
                            .flatMap(orgIds -> organizationService.getByIds(orgIds)
                                    .collectList()
                                    .map(it -> it.stream().collect(Collectors.toMap(Organization::getId, Function.identity())))
                            )
                            .cache();


                    return applicationFlux
                            .flatMap(application -> Mono.zip(Mono.just(application), userMapMono, orgMapMono))
                            .map(tuple -> {
                                // build view
                                Application application = tuple.getT1();
                                Map<String, User> userMap = tuple.getT2();
                                Map<String, Organization> orgMap = tuple.getT3();
                                return MarketplaceApplicationInfoView.builder()
                                        .applicationId(application.getId())
                                        .name(application.getName())
                                        .applicationType(application.getApplicationType())
                                        .applicationStatus(application.getApplicationStatus())
                                        .orgId(application.getOrganizationId())
                                        .orgName(orgName(orgMap, application.getOrganizationId()))
                                        .creatorEmail(Optional.ofNullable(userMap.get(application.getCreatedBy()))
                                                .map(User::getName)
                                                .orElse(""))
                                        .createAt(application.getCreatedAt().toEpochMilli())
                                        .createBy(application.getCreatedBy())
                                        .build();
                            });

                });
    }

    @Override
    public Flux<MarketplaceBundleInfoView> getAllMarketplaceBundles() {

        return sessionUserService.isAnonymousUser()
                .flatMapMany(isAnonymousUser -> {

                    if(config.getMarketplace().isPrivateMode() && isAnonymousUser) {
                        return Mono.empty();
                    }

                    // bundle flux
                    Flux<Bundle> bundleFlux = FluxHelper.cacheCompletely(Flux.defer(bundleService::findAllMarketplaceBundles));

                    // user map
                    Mono<Map<String, User>> userMapMono = bundleFlux
                            .flatMap(bundle -> emptyIfNull(bundle.getCreatedBy()))
                            .collectList()
                            .flatMap(userService::getByIds)
                            .cache();

                    // org map
                    Mono<Map<String, Organization>> orgMapMono = bundleFlux
                            .flatMap(bundle -> emptyIfNull(bundle.getOrganizationId()))
                            .collectList()
                            .flatMap(orgIds -> organizationService.getByIds(orgIds)
                                    .collectList()
                                    .map(it -> it.stream().collect(Collectors.toMap(Organization::getId, Function.identity())))
                            )
                            .cache();


                    return bundleFlux
                            .flatMap(bundle -> Mono.zip(Mono.just(bundle), userMapMono, orgMapMono))
                            .map(tuple2 -> {
                                // build view
                                Bundle bundle = tuple2.getT1();
                                Map<String, User> userMap = tuple2.getT2();
                                Map<String, Organization> orgMap = tuple2.getT3();

                                return MarketplaceBundleInfoView.builder()
                                        .bundleId(bundle.getId())
                                        .bundleGid(bundle.getGid())
                                        .name(bundle.getName())
                                        .bundleStatus(bundle.getBundleStatus())
                                        .orgId(bundle.getOrganizationId())
                                        .orgName(orgName(orgMap, bundle.getOrganizationId()))
                                        .creatorEmail(Optional.ofNullable(userMap.get(bundle.getCreatedBy()))
                                                .map(User::getName)
                                                .orElse(""))
                                        .createAt(bundle.getCreatedAt().toEpochMilli())
                                        .createBy(bundle.getCreatedBy())
                                        .build();

                            });

                });
    }

    @Override
    public Flux<MarketplaceBundleInfoView> getAllAgencyProfileBundles() {

        return sessionUserService.getVisitorOrgMemberCache()
                .flatMapMany(orgMember -> {
                    // bundle flux
                    Flux<Bundle> bundleFlux = FluxHelper.cacheCompletely(Flux.defer(bundleService::findAllAgencyProfileBundles));

                    // user map
                    Mono<Map<String, User>> userMapMono = bundleFlux
                            .flatMap(bundle -> emptyIfNull(bundle.getCreatedBy()))
                            .collectList()
                            .flatMap(creatorIds -> userService.getByIds(creatorIds))
                            .cache();

                    // org map
                    Mono<Map<String, Organization>> orgMapMono = bundleFlux
                            .flatMap(bundle -> emptyIfNull(bundle.getOrganizationId()))
                            .collectList()
                            .flatMap(orgIds -> organizationService.getByIds(orgIds)
                                    .collectList()
                                    .map(it -> it.stream().collect(Collectors.toMap(Organization::getId, Function.identity())))
                            )
                            .cache();


                    return bundleFlux
                            .flatMap(bundle -> Mono.zip(Mono.just(bundle), userMapMono, orgMapMono))
                            .map(tuple -> {
                                // build view
                                Bundle bundle = tuple.getT1();
                                Map<String, User> userMap = tuple.getT2();
                                Map<String, Organization> orgMap = tuple.getT3();
                                return MarketplaceBundleInfoView.builder()
                                        .bundleId(bundle.getId())
                                        .bundleGid(bundle.getGid())
                                        .name(bundle.getName())
                                        .bundleStatus(bundle.getBundleStatus())
                                        .orgId(bundle.getOrganizationId())
                                        .orgName(orgName(orgMap, bundle.getOrganizationId()))
                                        .creatorEmail(Optional.ofNullable(userMap.get(bundle.getCreatedBy()))
                                                .map(User::getName)
                                                .orElse(""))
                                        .createAt(bundle.getCreatedAt().toEpochMilli())
                                        .createBy(bundle.getCreatedBy())
                                        .build();
                            });

                });
    }

    /**
     * Whether the bundle belongs to the workspace {@code orgId}: the bundle lists are those of the current workspace
     * only. A blank workspace id matches nothing, and neither does a bundle stored without an organization.
     */
    private static boolean isInWorkspace(Bundle bundle, @Nullable String orgId) {
        return StringUtils.isNotBlank(orgId) && orgId.equals(bundle.getOrganizationId());
    }

    /**
     * A text setting of a published DSL, or null when it is missing or not text (BF-034: a number or a map there failed the
     * whole listing with a ClassCastException). A setting of another type is dropped, not converted.
     */
    @Nullable
    private static String settingText(Map<String, Object> settings, String key) {
        return settings.get(key) instanceof String text ? text : null;
    }

    /**
     * The name of a listing entry's organization, or {@link #UNKNOWN_ORG_NAME} when the organization no longer exists (BF-034:
     * a deleted organization failed the whole listing with a NullPointerException).
     */
    private static String orgName(Map<String, Organization> orgMap, String orgId) {
        return Optional.ofNullable(orgMap.get(orgId)).map(Organization::getName).orElse(UNKNOWN_ORG_NAME);
    }

    private Mono<ApplicationInfoView> buildView(Application application, ResourceRole maxRole, Map<String, User> userMap, @Nullable Instant lastViewTime,
                                          Long bundlePosition, boolean withContainerSize) {
        return application.getTitle(applicationRecordService)
                .zipWith(application.getDescription(applicationRecordService))
                .zipWith(application.getCategory(applicationRecordService), TupleUtils::merge)
                .zipWith(application.getIcon(applicationRecordService), TupleUtils::merge)
                .zipWith(applicationRecordService.getLatestRecordByApplicationId(application.getId()).map(Optional::of).switchIfEmpty(Mono.just(Optional.empty())), TupleUtils::merge)
                .flatMap(tuple -> {
                    Optional<ApplicationVersion> lastAppRecord = tuple.getT5();
                    ApplicationInfoView.ApplicationInfoViewBuilder applicationInfoViewBuilder = ApplicationInfoView.builder()
                        .applicationId(application.getId())
                        .applicationGid(application.getGid())
                        .orgId(application.getOrganizationId())
                        .name(application.getName())
                        .title(tuple.getT1())
                        .description(tuple.getT2())
                        .category(tuple.getT3())
                        .icon(tuple.getT4())
                        .published(lastAppRecord.isPresent())
                        .publishedVersion(lastAppRecord.map(ApplicationVersion::version).orElse(null))
                        .lastPublishedTime(lastAppRecord.map(ApplicationVersion::getCreatedAt).orElse(null))
                        .createBy(Optional.ofNullable(userMap.get(application.getCreatedBy()))
                                .map(User::getName)
                                .orElse(""))
                        .createAt(application.getCreatedAt().toEpochMilli())
                        .role(maxRole.getValue())
                        .applicationType(application.getApplicationType())
                        .applicationStatus(application.getApplicationStatus())
                        .lastModifyTime(application.getUpdatedAt())
                        .lastViewTime(lastViewTime)
                        .lastEditedAt(application.getLastEditedAt())
                        .publicToAll(application.isPublicToAll())
                        .publicToMarketplace(application.isPublicToMarketplace())
                        .agencyProfile(application.agencyProfile());
                    if (withContainerSize) {
                        return application.getLiveContainerSize(applicationRecordService).map(size -> applicationInfoViewBuilder
                                .containerSize(size)
                                .build())
                                .switchIfEmpty(Mono.just(applicationInfoViewBuilder
                                        .containerSize(null)
                                        .build()));
                    }
                    return Mono.just(applicationInfoViewBuilder.build());
        }).delayUntil(applicationInfoView -> {
            String applicationId = applicationInfoView.getApplicationId();
            return folderElementRelationService.getByElementIds(List.of(applicationId))
                    .doOnNext(folderElement -> {
                        applicationInfoView.setFolderId(folderElement.folderId());
                    }).then();
        });
    }

}
