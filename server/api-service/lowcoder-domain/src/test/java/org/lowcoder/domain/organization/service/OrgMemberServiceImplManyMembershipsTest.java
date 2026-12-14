package org.lowcoder.domain.organization.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.lowcoder.infra.birelation.BiRelationBizType.ORG_MEMBER;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.lowcoder.domain.group.service.GroupMemberService;
import org.lowcoder.domain.group.service.GroupService;
import org.lowcoder.domain.organization.model.MemberRole;
import org.lowcoder.domain.organization.model.OrgMember;
import org.lowcoder.domain.organization.model.OrgMemberState;
import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.model.OrganizationState;
import org.lowcoder.infra.birelation.BiRelation;
import org.lowcoder.infra.birelation.BiRelationService;
import org.lowcoder.sdk.config.CommonConfig;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/**
 * A user who is a member of 449 or more organizations, as the super admin is of every organization: the listings of
 * memberships answer all of them and mark the current one. Without a database; the relation and organization services
 * are mocks, the memberships come from a generated list. A listing that waits per item on a collect of the same cached
 * memberships stops answering at that size.
 */
class OrgMemberServiceImplManyMembershipsTest {

    private static final String LOG_PREFIX = "[OrgMemberServiceImplManyMembershipsTest] ";
    private static final Duration WAIT = Duration.ofSeconds(5);
    /** The smallest list that stalled a listing (448 items completed), and a larger one. */
    private static final int FIRST_STALLING_LIST_SIZE = 449;
    private static final int LARGE_LIST_SIZE = 1000;
    private static final String USER_ID = "super-admin";
    private static final String ORG_PREFIX = "org-";

    private final BiRelationService biRelationService = mock(BiRelationService.class);
    private final OrganizationService organizationService = mock(OrganizationService.class);
    private OrgMemberServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new OrgMemberServiceImpl(biRelationService, mock(GroupMemberService.class), mock(GroupService.class),
                organizationService, new CommonConfig());
    }

    private static void say(String format, Object... args) {
        System.out.println(LOG_PREFIX + String.format(format, args));
    }

    private static BiRelation membership(int index, String state) {
        BiRelation relation = BiRelation.builder()
                .bizType(ORG_MEMBER)
                .sourceId(ORG_PREFIX + index)
                .targetId(USER_ID)
                .relation(MemberRole.SUPER_ADMIN.getValue())
                .state(state)
                .build();
        relation.setCreatedAt(Instant.parse("2024-01-01T00:00:00Z"));
        return relation;
    }

    /** {@code count} memberships; the one at {@code currentIndex} is the current one, or none when it is negative. */
    private void stubMemberships(int count, int currentIndex) {
        List<BiRelation> memberships = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            memberships.add(membership(i, i == currentIndex ? OrgMemberState.CURRENT.getValue() : OrgMemberState.NORMAL.getValue()));
        }
        when(biRelationService.getByTargetId(ORG_MEMBER, USER_ID)).thenAnswer(invocation -> Flux.fromIterable(memberships));
        when(organizationService.getByIds(anyCollection())).thenAnswer(invocation -> {
            List<Organization> organizations = new ArrayList<>();
            for (Object orgId : (java.util.Collection<?>) invocation.getArgument(0)) {
                Organization organization = Organization.builder().state(OrganizationState.ACTIVE).build();
                organization.setId((String) orgId);
                organizations.add(organization);
            }
            return Flux.fromIterable(organizations);
        });
        when(biRelationService.updateState(eq(ORG_MEMBER), any(), eq(USER_ID), any())).thenReturn(Mono.just(true));
    }

    /** The current membership is answered, wherever it is in the list, and nothing is marked again. */
    @ParameterizedTest(name = "{0} memberships, current one marked")
    @ValueSource(ints = {FIRST_STALLING_LIST_SIZE, LARGE_LIST_SIZE})
    void getCurrentOrgMember_answersTheMarkedMembershipOfAVeryLongList(int count) {
        stubMemberships(count, count - 1);

        OrgMember current = service.getCurrentOrgMember(USER_ID).block(WAIT);

        assertThat(current).isNotNull();
        assertThat(current.getOrgId()).isEqualTo(ORG_PREFIX + (count - 1));
        assertThat(current.isCurrentOrg()).isTrue();
        say("getCurrentOrgMember with %d memberships -> %s", count, current.getOrgId());
    }

    /** No current mark: the first membership is answered and marked as the current one. */
    @ParameterizedTest(name = "{0} memberships, none marked")
    @ValueSource(ints = {FIRST_STALLING_LIST_SIZE, LARGE_LIST_SIZE})
    void getCurrentOrgMember_marksTheFirstMembershipWhenNoneIsCurrent(int count) {
        stubMemberships(count, -1);

        OrgMember current = service.getCurrentOrgMember(USER_ID).block(WAIT);

        assertThat(current).isNotNull();
        assertThat(current.getOrgId()).isEqualTo(ORG_PREFIX + 0);
        verify(biRelationService).updateState(ORG_MEMBER, ORG_PREFIX + 0, USER_ID, OrgMemberState.CURRENT.getValue());
        say("getCurrentOrgMember with %d memberships, none current -> %s marked", count, current.getOrgId());
    }

    /** The information lists every membership next to the current one. */
    @ParameterizedTest(name = "{0} memberships")
    @ValueSource(ints = {FIRST_STALLING_LIST_SIZE, LARGE_LIST_SIZE})
    void getUserOrgMemberInfo_listsEveryMembership(int count) {
        stubMemberships(count, count / 2);

        var info = service.getUserOrgMemberInfo(USER_ID).block(WAIT);

        assertThat(info).isNotNull();
        assertThat(info.orgMembers()).extracting(OrgMember::getOrgId)
                .containsExactlyInAnyOrderElementsOf(IntStream.range(0, count).mapToObj(i -> ORG_PREFIX + i).toList());
        assertThat(info.currentOrgMember().getOrgId()).isEqualTo(ORG_PREFIX + (count / 2));
        say("getUserOrgMemberInfo with %d memberships -> %d listed", count, info.orgMembers().size());
    }
}
