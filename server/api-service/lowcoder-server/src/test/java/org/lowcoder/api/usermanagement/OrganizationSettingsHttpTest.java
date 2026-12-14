package org.lowcoder.api.usermanagement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;

import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.lowcoder.api.contract.support.ContractTestClient;
import org.lowcoder.api.home.SessionUserService;
import org.lowcoder.api.util.GidService;
import org.lowcoder.domain.organization.model.MemberRole;
import org.lowcoder.domain.organization.model.OrgMember;
import org.lowcoder.domain.organization.model.OrgMemberState;
import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.model.Organization.OrganizationCommonSettings;
import org.lowcoder.domain.organization.service.OrgMemberService;
import org.lowcoder.domain.organization.service.OrganizationService;
import org.lowcoder.infra.constant.Url;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.reactive.server.EntityExchangeResult;

import reactor.core.publisher.Mono;

/**
 * P2 at the HTTP level: the production {@link OrganizationController} and the real {@link OrgApiServiceImpl} behind it, with the
 * stores mocked. The organization holds an npm registry credential and a password-reset template (each with its update time) and
 * one plain setting; the serialized body of {@code GET /{orgId}/common-settings} and of {@code GET /{orgId}} (active and
 * {@code withDeleted}) must keep the plain setting and omit every marker for a plain member, and keep them for an admin.
 * Limits: the stores are mocks; the exact-id lookup against a real database is {@code OrganizationServiceImplMongoTest}'s.
 */
class OrganizationSettingsHttpTest {

    private static final String LOG_PREFIX = "[OrganizationSettingsHttpTest] ";
    private static final String ORG_ID = "OrganizationSettingsHttpTest.orgId";
    private static final String VISITOR_ID = "OrganizationSettingsHttpTest.visitor";
    private static final String NPM_MARKER = "NPM-CREDENTIAL-MARKER-5101";
    private static final String TEMPLATE_MARKER = "RESET-TEMPLATE-MARKER-5102";
    private static final String PLAIN_KEY = "themeId";
    private static final String PLAIN_VALUE = "PLAIN-SETTING-VALUE-5103";
    private static final String COMMON_SETTINGS_PATH = Url.ORGANIZATION_URL + "/{orgId}/common-settings";
    private static final String ORGANIZATION_PATH = Url.ORGANIZATION_URL + "/{orgId}";
    private static final String WITH_DELETED_PARAM = "withDeleted";

    private static OrganizationCommonSettings storedSettings() {
        OrganizationCommonSettings settings = new OrganizationCommonSettings();
        settings.put(OrganizationCommonSettings.NPM_REGISTRIES, List.of(Map.of("auth", Map.of("credentials", NPM_MARKER))));
        settings.put(OrganizationCommonSettings.updateTimeKey(OrganizationCommonSettings.NPM_REGISTRIES), 1L);
        settings.put(OrganizationCommonSettings.PASSWORD_RESET_EMAIL_TEMPLATE, TEMPLATE_MARKER);
        settings.put(OrganizationCommonSettings.updateTimeKey(OrganizationCommonSettings.PASSWORD_RESET_EMAIL_TEMPLATE), 2L);
        settings.put(PLAIN_KEY, PLAIN_VALUE);
        return settings;
    }

    private static Organization storedOrganization() {
        Organization organization = new Organization();
        organization.setId(ORG_ID);
        organization.setName("settings-org");
        organization.setCommonSettings(storedSettings());
        return organization;
    }

    static Stream<MemberRole> readers() {
        return Stream.of(MemberRole.MEMBER, MemberRole.ADMIN, MemberRole.SUPER_ADMIN);
    }

    private static boolean sees(MemberRole role) {
        return role != MemberRole.MEMBER;
    }

    /** A client whose controller runs the real {@link OrgApiServiceImpl}; {@code role} is the visitor's role in the organization. */
    private ContractTestClient client(MemberRole role) {
        ContractTestClient.Builder builder = ContractTestClient.builder();
        OrgMemberService orgMemberService = builder.mock(OrgMemberService.class);
        OrganizationService organizationService = builder.mock(OrganizationService.class);
        Mockito.when(builder.mock(GidService.class).convertOrganizationIdToObjectIdOrRefuse(anyString()))
                .thenAnswer(invocation -> Mono.just(invocation.getArgument(0)));
        Mockito.when(orgMemberService.getOrgMember(ORG_ID, VISITOR_ID))
                .thenReturn(Mono.just(new OrgMember(ORG_ID, VISITOR_ID, role, OrgMemberState.CURRENT.getValue(), 100L)));
        Mockito.when(organizationService.getActiveByObjectId(ORG_ID)).thenAnswer(invocation -> Mono.just(storedOrganization()));
        Mockito.when(organizationService.getByObjectIdWithDeleted(ORG_ID)).thenAnswer(invocation -> Mono.just(storedOrganization()));
        OrgApiServiceImpl service = new OrgApiServiceImpl();
        ReflectionTestUtils.setField(service, "sessionUserService", builder.mock(SessionUserService.class));
        ReflectionTestUtils.setField(service, "orgMemberService", orgMemberService);
        ReflectionTestUtils.setField(service, "organizationService", organizationService);
        builder.singleton("orgApiService", service);
        return builder.visitor(VISITOR_ID, new OrgMember(ORG_ID, VISITOR_ID, role, OrgMemberState.CURRENT.getValue(), 100L))
                .controllerWithMockedDependencies(OrganizationController.class).build();
    }

    private static String body(EntityExchangeResult<byte[]> result) {
        assertThat(result.getStatus()).isEqualTo(HttpStatus.OK);
        String body = new String(result.getResponseBodyContent(), java.nio.charset.StandardCharsets.UTF_8);
        System.out.println(LOG_PREFIX + "body " + body);
        return body;
    }

    private static void assertSettingsBody(String body, boolean full) {
        assertThat(body).contains(PLAIN_VALUE);
        if (full) {
            assertThat(body).contains(NPM_MARKER).contains(TEMPLATE_MARKER);
        } else {
            assertThat(body).doesNotContain(NPM_MARKER).doesNotContain(TEMPLATE_MARKER)
                    .doesNotContain(OrganizationCommonSettings.NPM_REGISTRIES).doesNotContain(OrganizationCommonSettings.PASSWORD_RESET_EMAIL_TEMPLATE);
        }
    }

    /** Catches the settings route answering the registry credentials or the reset template to a plain member, or dropping the plain setting. */
    @ParameterizedTest(name = "role {0}")
    @MethodSource("readers")
    void getOrgCommonSettings_serializedBodyKeepsThePlainSettingAndOmitsTheMarkersForAMember(MemberRole role) {
        try (ContractTestClient client = client(role)) {
            EntityExchangeResult<byte[]> result = client.web().get().uri(COMMON_SETTINGS_PATH, ORG_ID).exchange().expectBody().returnResult();
            assertSettingsBody(body(result), sees(role));
        }
    }

    /** Catches the general organization read, active and {@code withDeleted}, answering the markers to a plain member. */
    @ParameterizedTest(name = "role {0}")
    @MethodSource("readers")
    void getOrganization_serializedBodyKeepsThePlainSettingAndOmitsTheMarkersForAMember(MemberRole role) {
        try (ContractTestClient client = client(role)) {
            assertSettingsBody(body(client.web().get().uri(ORGANIZATION_PATH, ORG_ID).exchange().expectBody().returnResult()), sees(role));
            assertSettingsBody(body(client.web().get().uri(uri -> uri.path(ORGANIZATION_PATH).queryParam(WITH_DELETED_PARAM, true).build(ORG_ID))
                    .exchange().expectBody().returnResult()), sees(role));
        }
    }

    /** Pins that the harness really reads the admin answer: a body without any marker for an admin would make the member cases vacuous. */
    @Test
    void theHarnessServesTheMarkersToAnAdmin() {
        try (ContractTestClient client = client(MemberRole.ADMIN)) {
            String body = body(client.web().get().uri(COMMON_SETTINGS_PATH, ORG_ID).exchange().expectBody().returnResult());
            assertThat(body).contains(NPM_MARKER).contains(TEMPLATE_MARKER).contains(PLAIN_VALUE);
        }
    }
}
