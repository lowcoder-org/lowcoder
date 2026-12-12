package org.lowcoder.domain.organization.service;

import java.util.Collection;

import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.model.Organization.OrganizationCommonSettings;
import org.lowcoder.domain.user.model.User;
import org.lowcoder.infra.annotation.NonEmptyMono;
import org.lowcoder.infra.annotation.PossibleEmptyMono;
import org.springframework.http.codec.multipart.Part;
import org.springframework.data.domain.Pageable;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

public interface OrganizationService {

    public static final String PASSWORD_RESET_EMAIL_TEMPLATE_DEFAULT = "<p>Hi, %s<br/>" +
            "Here is the link to reset your password: %s<br/>" +
            "Please note that the link will expire after 12 hours.<br/><br/></p>";

    @PossibleEmptyMono
    Mono<Organization> getOrganizationInEnterpriseMode();

    Mono<Organization> create(Organization organization, String creatorUserId, boolean isSuperAdmin);

    Mono<Organization> createDefault(User user, boolean isSuperAdmin);

    Mono<Organization> getById(String id);

    Mono<Organization> getByIdWithDeleted(String id);

    /** The active organization with exactly this object id; a gid or a slug is never matched. */
    Mono<Organization> getActiveByObjectId(String objectId);

    /** The organization with exactly this object id, deleted ones included; a gid or a slug is never matched. */
    Mono<Organization> getByObjectIdWithDeleted(String objectId);

    @NonEmptyMono
    Flux<Organization> getByIds(Collection<String> ids);
    @NonEmptyMono
    Flux<Organization> getAllActive();

    Mono<OrganizationCommonSettings> getOrgCommonSettings(String orgId);

    Mono<Boolean> uploadLogo(String organizationId, Part filePart);

    Mono<Boolean> deleteLogo(String organizationId);

    Mono<Boolean> update(String orgId, Organization updateOrg);

    Mono<Boolean> delete(String orgId);

    Mono<Organization> getBySourceAndTpCompanyId(String source, String companyId);

    @PossibleEmptyMono
    Mono<Organization> getByDomain();

    Mono<Boolean> updateCommonSettings(String orgId, String key, Object value);

    Mono<Organization> updateSlug(String organizationId, String newSlug);

    Flux<Organization> findUserOrgs(String userId, String orgName, Pageable pageable);
    Mono<Long> countUserOrgs(String userId, String orgName);
}
