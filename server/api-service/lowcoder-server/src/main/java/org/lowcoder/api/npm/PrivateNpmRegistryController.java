package org.lowcoder.api.npm;

import lombok.RequiredArgsConstructor;
import org.jetbrains.annotations.NotNull;
import org.lowcoder.api.home.SessionUserService;
import org.lowcoder.domain.application.service.ApplicationServiceImpl;
import org.lowcoder.domain.organization.model.OrgMember;
import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.service.OrgMemberServiceImpl;
import org.lowcoder.domain.organization.service.OrganizationService;
import org.lowcoder.domain.permission.model.ResourceAction;
import org.lowcoder.domain.plugin.client.PayloadLogging;
import org.lowcoder.domain.permission.service.ResourcePermissionService;
import org.lowcoder.infra.constant.NewUrl;
import org.lowcoder.infra.js.NodeServerHelper;
import org.lowcoder.sdk.webclient.WebClientBuildHelper;
import org.springframework.core.io.Resource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Mono;

import java.util.ArrayList;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

@RequiredArgsConstructor
@RestController
@RequestMapping(NewUrl.NPM_REGISTRY)
public class PrivateNpmRegistryController implements PrivateNpmRegistryEndpoint{
    private final OrganizationService organizationService;
    private final SessionUserService sessionUserService;
    private final NodeServerHelper nodeServerHelper;

    private static final String NPM_REGISTRY_METADATA = "npm/registry";
    private static final String NPM_REGISTRY_ASSET = "npm/package";
    private final OrgMemberServiceImpl orgMemberServiceImpl;
    private final ApplicationServiceImpl applicationServiceImpl;
    private final ResourcePermissionService resourcePermissionService;

    @Override
    public Mono<ResponseEntity<Resource>> getNpmPackageMeta(String applicationId, String path) {
        return forwardToNodeService(applicationId, path, NPM_REGISTRY_METADATA);
    }

    @Override
    public Mono<ResponseEntity<Resource>> getNpmPackageAsset(String applicationId, String path) {
        return forwardToNodeService(applicationId, path, NPM_REGISTRY_ASSET);
    }

    /**
     * The workspace id (the cache namespace of node-service) of a visitor whose membership lookup failed. It is a safe path
     * segment of its own: never the id of a workspace, and not the legacy {@code default}, under which packages of the
     * default workspace may have been cached with its credentials.
     */
    static final String VISITOR_WITHOUT_MEMBERSHIP_WORKSPACE = "visitor-without-workspace";

    /**
     * The common settings of the visitor's workspace, looked up by exactly the object id the visitor's membership names: the
     * generic lookup tries a slug first, so another workspace whose slug equals this id would hand over its registry
     * credentials. A visitor without a membership (the lookup failed, the route is open to anonymous callers) has no
     * workspace: it gets no registries, never those of the {@code default} workspace.
     */
    private Mono<Organization.OrganizationCommonSettings> registrySettings(Optional<OrgMember> membership) {
        if (membership.isEmpty()) {
            Organization.OrganizationCommonSettings none = new Organization.OrganizationCommonSettings();
            none.put("npmRegistries", new ArrayList<>(0));
            return Mono.just(none);
        }
        return organizationService.getActiveByObjectId(membership.get().getOrgId()).map(Organization::getCommonSettings);
    }

    /**
     * Forwards an npm registry/package request to node-service with the workspace's {@code npmRegistries} setting
     * (registry URL and credential). For an {@code applicationId} other than {@code "none"}, the visitor must have
     * READ on that app id (D-35): the check runs, and resolves the app's workspace as part of resolving the
     * permission, before {@code applicationServiceImpl.findById}, {@code organizationService.getById} or
     * {@code getOrgCommonSettings} are called, and before anything is forwarded to node-service. Clients send the
     * OUTERMOST, actually READ-checked host app id for a component embedded in a module (never the module's own
     * id): see {@code ExternalEditorContext.readCheckedApplicationId}. The {@code "none"} branch is unchanged: it
     * uses the visitor's own current workspace and performs no permission check.
     */
    @NotNull
    private Mono<ResponseEntity<Resource>> forwardToNodeService(String applicationId, String path, String prefix) {

        String withoutLeadingSlash = path.startsWith("/") ? path.substring(1) : path;
        if(applicationId.equals("none")) {
            return sessionUserService.getVisitorOrgMemberCache()
                    .map(Optional::of)
                    .onErrorResume(e -> Mono.just(Optional.<OrgMember>empty()))
                    .flatMap(membership -> registrySettings(membership)
                            .onErrorResume(e -> {
                                // Handle errors fetching organization settings and provide defaults
                                Organization.OrganizationCommonSettings defaultSettings = new Organization.OrganizationCommonSettings();
                                defaultSettings.put("npmRegistries", new ArrayList<>(0));
                                return Mono.just(defaultSettings);
                            })
                            .flatMap(organizationCommonSettings -> {
                                Map<String, Object> config = Map.of(
                                        "npmRegistries", Objects.requireNonNullElse(
                                                organizationCommonSettings.get("npmRegistries"),
                                                new ArrayList<>(0)
                                        ),
                                        "workspaceId", membership.map(OrgMember::getOrgId).orElse(VISITOR_WITHOUT_MEMBERSHIP_WORKSPACE)
                                );
                                return WebClientBuildHelper.builder()
                                        .systemProxy()
                                        .build()
                                        .post()
                                        .uri(nodeServerHelper.createUri(prefix + "/" + withoutLeadingSlash))
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .body(PayloadLogging.withoutPayloadLogging(config))
                                        .retrieve()
                                        .toEntity(Resource.class)
                                        .map(response -> ResponseEntity
                                                .status(response.getStatusCode())
                                                .headers(response.getHeaders())
                                                .body(response.getBody())
                                        );
                            }));

        } else{
            return sessionUserService.getVisitorId()
                    .flatMap(visitorId -> resourcePermissionService.checkResourcePermissionWithError(visitorId, applicationId, ResourceAction.READ_APPLICATIONS))
                    .then(Mono.defer(() -> applicationServiceImpl.findById(applicationId).flatMap(application -> organizationService.getActiveByObjectId(application.getOrganizationId())).flatMap(orgMember -> Mono.just(orgMember.getCommonSettings()).flatMap(organizationCommonSettings -> {
                Map<String, Object> config = Map.of("npmRegistries", Objects.requireNonNullElse(organizationCommonSettings.get("npmRegistries"), new ArrayList<>(0)), "workspaceId", orgMember.getId());
                return WebClientBuildHelper.builder()
                        .systemProxy()
                        .build()
                        .post()
                        .uri(nodeServerHelper.createUri(prefix + "/" + withoutLeadingSlash))
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(PayloadLogging.withoutPayloadLogging(config))
                        .retrieve().toEntity(Resource.class)
                        .map(response -> {
                            return ResponseEntity
                                    .status(response.getStatusCode())
                                    .headers(response.getHeaders())
                                    .body(response.getBody());
                        });
            })))); // closes: Mono.defer(..), the getOrgCommonSettings flatMap, the getById flatMap, the findById flatMap
        }
    }
}
