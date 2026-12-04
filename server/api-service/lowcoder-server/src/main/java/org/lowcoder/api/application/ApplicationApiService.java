package org.lowcoder.api.application;

import jakarta.annotation.Nonnull;
import org.lowcoder.api.application.view.ApplicationInfoView;
import org.lowcoder.api.application.view.ApplicationPermissionView;
import org.lowcoder.api.application.view.ApplicationPublishRequest;
import org.lowcoder.api.application.view.ApplicationView;
import org.lowcoder.domain.application.model.Application;
import org.lowcoder.domain.application.model.EditingDslSaveMarker;
import org.lowcoder.domain.application.model.ApplicationRequestType;
import org.lowcoder.domain.permission.model.ResourceAction;
import org.lowcoder.domain.permission.model.ResourcePermission;
import org.lowcoder.domain.permission.model.ResourceRole;
import org.springframework.web.bind.annotation.PathVariable;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.util.List;
import java.util.Set;

public interface ApplicationApiService {
    Mono<ApplicationView> create(ApplicationEndpoints.CreateApplicationRequest createApplicationRequest);

    Flux<ApplicationInfoView> getRecycledApplications(String name, String category);

    Mono<ApplicationView> delete(String applicationId);

    Mono<Boolean> recycle(String applicationId);

    Mono<Boolean> restore(String applicationId);

    Mono<ApplicationView> getEditingApplication(String applicationId, Boolean withDeleted);

    Mono<ApplicationView> getPublishedApplication(String applicationId, ApplicationRequestType requestType, Boolean withDeleted);

    Mono<Void> updateUserApplicationLastViewTime(String applicationId);

    /**
     * Updates the application. With a {@code marker} and a DSL in {@code application}, the DSL is written only if no save of
     * the same editor session with a higher number is held, else the answer is EDITING_DSL_OUTDATED (409); a document gone at
     * the write is NO_RESOURCE_FOUND. Without a marker, or without a DSL, the write is unconditional.
     */
    Mono<ApplicationView> update(String applicationId, Application application, Boolean updateStatus, EditingDslSaveMarker marker);

    Mono<ApplicationView> publish(String applicationId, ApplicationPublishRequest applicationPublishRequest);

    Mono<Boolean> updateEditState(String applicationId, ApplicationEndpoints.UpdateEditStateRequest updateEditStateRequest);

    Mono<Boolean> grantPermission(String applicationId,
                                  Set<String> userIds,
                                  Set<String> groupIds, ResourceRole role);

    Mono<Boolean> updatePermission(String applicationId, String permissionId, ResourceRole role);

    Mono<Boolean> removePermission(String applicationId, String permissionId);

    Mono<ApplicationPermissionView> getApplicationPermissions(String applicationId);

    Mono<ApplicationView> createFromTemplate(String templateId);

    @Nonnull
    Mono<ResourcePermission> checkPermissionWithReadableErrorMsg(String applicationId, ResourceAction action);

    @Nonnull
    Mono<ResourcePermission> checkApplicationPermissionWithReadableErrorMsg(String applicationId, ResourceAction action, ApplicationRequestType requestType);

    Mono<Boolean> setApplicationPublicToAll(String applicationId, boolean publicToAll);

    Mono<Boolean> setApplicationPublicToMarketplace(String applicationId, ApplicationEndpoints.ApplicationPublicToMarketplaceRequest request);

    // Falk: why we have request.publicToMarketplace() - but here only agencyProfile? Not from request?
    Mono<Boolean> setApplicationAsAgencyProfile(String applicationId, boolean agencyProfile);

    Mono<Application> updateSlug(String applicationId, String slug);

    Mono<List<Object>> getGroupsOrMembersWithoutPermissions(String appId);
}
