package org.lowcoder.domain.organization.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.Objects;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.lowcoder.domain.asset.service.AssetRepository;
import org.lowcoder.domain.asset.service.AssetService;
import org.lowcoder.domain.group.service.GroupService;
import org.lowcoder.domain.organization.model.MemberRole;
import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.repository.OrganizationRepository;
import org.lowcoder.domain.user.repository.UserRepository;
import org.lowcoder.infra.birelation.BiRelationService;
import org.lowcoder.infra.mongo.MongoUpsertHelper;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.dynamic.ConfigCenter;
import org.springframework.context.ApplicationContext;

import reactor.core.publisher.Mono;

/**
 * {@code OrganizationServiceImpl.create}: the creator's membership is added with {@code addMemberOrRaiseRole}, because the
 * creator's own sign-in may have added the same pair between the organization's save and this step; a failure of that step
 * fails the creation. Without a database; the services and the repositories are mocks.
 */
class OrganizationServiceImplCreatorMembershipTest {

    private static final String LOG_PREFIX = "[OrganizationServiceImplCreatorMembershipTest] ";
    private static final Duration WAIT = Duration.ofSeconds(5);
    private static final String ORG_ID = "org-1";
    private static final String CREATOR_ID = "creator-1";
    private static final String MEMBERSHIP_FAILED = "membership failed";
    private static final String NO_ORGANIZATION_CREATED = "the creation completed without an organization";

    private final OrgMemberService orgMemberService = mock(OrgMemberService.class);
    private final OrganizationRepository repository = mock(OrganizationRepository.class);
    private final GroupService groupService = mock(GroupService.class);
    private final UserRepository userRepository = mock(UserRepository.class);
    private OrganizationServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new OrganizationServiceImpl(userRepository, mock(AssetRepository.class), mock(AssetService.class), orgMemberService,
                mock(MongoUpsertHelper.class), repository, groupService, mock(ApplicationContext.class), mock(CommonConfig.class),
                mock(ConfigCenter.class), mock(BiRelationService.class));
        when(repository.save(any(Organization.class))).thenAnswer(call -> {
            Organization saved = call.getArgument(0);
            saved.setId(ORG_ID);
            return Mono.just(saved);
        });
        when(groupService.createAllUserGroup(ORG_ID)).thenReturn(Mono.empty());
        when(groupService.createDevGroup(ORG_ID)).thenReturn(Mono.empty());
        when(userRepository.findBySuperAdminIsTrue()).thenReturn(Mono.empty());
    }

    @ParameterizedTest(name = "isSuperAdmin={0} -> {1}")
    @CsvSource({"true,SUPER_ADMIN", "false,ADMIN"})
    void theCreatorMembershipIsAddedOrRaisedToTheCreatorsRole(boolean isSuperAdmin, MemberRole role) {
        when(orgMemberService.addMemberOrRaiseRole(ORG_ID, CREATOR_ID, role)).thenReturn(Mono.just(true));

        Organization created = Objects.requireNonNull(service.create(new Organization(), CREATOR_ID, isSuperAdmin).block(WAIT),
                NO_ORGANIZATION_CREATED);

        System.out.println(LOG_PREFIX + "created " + created.getId() + " with the creator as " + role);
        assertThat(created.getId()).isEqualTo(ORG_ID);
        verify(orgMemberService).addMemberOrRaiseRole(ORG_ID, CREATOR_ID, role);
        verify(orgMemberService, never()).addMember(anyString(), anyString(), any(MemberRole.class));
    }

    @Test
    void aFailureOfTheCreatorMembershipFailsTheCreation() {
        when(orgMemberService.addMemberOrRaiseRole(ORG_ID, CREATOR_ID, MemberRole.SUPER_ADMIN))
                .thenReturn(Mono.error(new IllegalStateException(MEMBERSHIP_FAILED)));

        Throwable error = catchThrowable(() -> service.create(new Organization(), CREATOR_ID, true).block(WAIT));

        System.out.println(LOG_PREFIX + "creation failed with " + error);
        assertThat(error).isInstanceOf(IllegalStateException.class).hasMessage(MEMBERSHIP_FAILED);
    }
}
