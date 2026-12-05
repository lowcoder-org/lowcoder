package org.lowcoder.domain.organization.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.lowcoder.infra.birelation.BiRelationBizType.ORG_MEMBER;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.time.Instant;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.lowcoder.domain.group.model.Group;
import org.lowcoder.domain.group.service.GroupMemberService;
import org.lowcoder.domain.group.service.GroupService;
import org.lowcoder.domain.organization.model.MemberRole;
import org.lowcoder.domain.organization.model.OrgMemberState;
import org.lowcoder.infra.birelation.BiRelation;
import org.lowcoder.infra.birelation.BiRelationService;
import org.lowcoder.sdk.config.CommonConfig;
import org.springframework.dao.DuplicateKeyException;

import reactor.core.publisher.Mono;

/**
 * {@code OrgMemberServiceImpl.addMemberOrRaiseRole}: the membership of an organization's creator when another request
 * (the creator's own sign-in) may have added the same pair a moment earlier. Only a collision of the organization
 * membership insert is taken: the role found is kept when it is the requested one or above, raised when below, and a role
 * that cannot be raised fails; a collision of the later all-users group insert is not taken. Without a database; the
 * relation, group and organization services are mocks.
 */
class OrgMemberServiceImplCreatorMembershipTest {

    private static final String LOG_PREFIX = "[OrgMemberServiceImplCreatorMembershipTest] ";
    private static final Duration WAIT = Duration.ofSeconds(5);
    private static final String ORG_ID = "org-1";
    private static final String USER_ID = "creator-1";
    private static final String GROUP_ID = "all-users-1";
    private static final String NORMAL_STATE = OrgMemberState.NORMAL.getValue();

    private final BiRelationService biRelationService = mock(BiRelationService.class);
    private final GroupMemberService groupMemberService = mock(GroupMemberService.class);
    private final GroupService groupService = mock(GroupService.class);
    private OrgMemberServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new OrgMemberServiceImpl(biRelationService, groupMemberService, groupService, mock(OrganizationService.class), new CommonConfig());
    }

    private static void say(String format, Object... args) {
        System.out.println(LOG_PREFIX + String.format(format, args));
    }

    private static BiRelation membership(MemberRole role) {
        BiRelation relation = BiRelation.builder().bizType(ORG_MEMBER).sourceId(ORG_ID).targetId(USER_ID).relation(role.getValue()).state(NORMAL_STATE).build();
        relation.setCreatedAt(Instant.parse("2024-01-01T00:00:00Z"));
        return relation;
    }

    private void insertAnswers(MemberRole role, Mono<BiRelation> answer) {
        when(biRelationService.addBiRelation(eq(ORG_MEMBER), eq(ORG_ID), eq(USER_ID), eq(role.getValue()), eq(NORMAL_STATE))).thenReturn(answer);
    }

    private void insertCollides(MemberRole role) {
        insertAnswers(role, Mono.error(new DuplicateKeyException("E11000 duplicate key")));
    }

    @Test
    void anInsertThatSucceedsAddsTheMemberToTheAllUsersGroup() {
        insertAnswers(MemberRole.SUPER_ADMIN, Mono.just(membership(MemberRole.SUPER_ADMIN)));
        Group allUsers = new Group();
        allUsers.setId(GROUP_ID);
        when(groupService.getAllUsersGroup(ORG_ID)).thenReturn(Mono.just(allUsers));
        when(groupMemberService.addMember(ORG_ID, GROUP_ID, USER_ID, MemberRole.MEMBER)).thenReturn(Mono.just(true));

        Boolean answer = service.addMemberOrRaiseRole(ORG_ID, USER_ID, MemberRole.SUPER_ADMIN).block(WAIT);

        say("insert succeeded: answer %s", answer);
        assertThat(answer).isTrue();
        verify(groupMemberService).addMember(ORG_ID, GROUP_ID, USER_ID, MemberRole.MEMBER);
        verify(biRelationService, never()).updateRelation(eq(ORG_MEMBER), anyString(), anyString(), anyString());
    }

    @Test
    void aCollisionWithALowerRoleRaisesItAndLeavesTheGroupAlone() {
        insertCollides(MemberRole.SUPER_ADMIN);
        when(biRelationService.getBiRelation(ORG_MEMBER, ORG_ID, USER_ID)).thenReturn(Mono.just(membership(MemberRole.MEMBER)));
        when(biRelationService.updateRelation(ORG_MEMBER, ORG_ID, USER_ID, MemberRole.SUPER_ADMIN.getValue())).thenReturn(Mono.just(true));

        Boolean answer = service.addMemberOrRaiseRole(ORG_ID, USER_ID, MemberRole.SUPER_ADMIN).block(WAIT);

        say("collision with member, super_admin requested: answer %s", answer);
        assertThat(answer).isTrue();
        verify(biRelationService).updateRelation(ORG_MEMBER, ORG_ID, USER_ID, MemberRole.SUPER_ADMIN.getValue());
        verify(groupService, never()).getAllUsersGroup(anyString());
    }

    @Test
    void aCollisionWithAHigherRoleKeepsItAndNeverLowersIt() {
        insertCollides(MemberRole.ADMIN);
        when(biRelationService.getBiRelation(ORG_MEMBER, ORG_ID, USER_ID)).thenReturn(Mono.just(membership(MemberRole.SUPER_ADMIN)));

        Boolean answer = service.addMemberOrRaiseRole(ORG_ID, USER_ID, MemberRole.ADMIN).block(WAIT);

        say("collision with super_admin, admin requested: answer %s", answer);
        assertThat(answer).isTrue();
        verify(biRelationService, never()).updateRelation(eq(ORG_MEMBER), anyString(), anyString(), anyString());
    }

    @Test
    void aRoleThatCannotBeRaisedFailsInsteadOfAnsweringFalse() {
        insertCollides(MemberRole.SUPER_ADMIN);
        when(biRelationService.getBiRelation(ORG_MEMBER, ORG_ID, USER_ID)).thenReturn(Mono.just(membership(MemberRole.MEMBER)));
        when(biRelationService.updateRelation(ORG_MEMBER, ORG_ID, USER_ID, MemberRole.SUPER_ADMIN.getValue())).thenReturn(Mono.just(false));

        Throwable error = catchThrowable(() -> service.addMemberOrRaiseRole(ORG_ID, USER_ID, MemberRole.SUPER_ADMIN).block(WAIT));

        say("update answered false: %s", error);
        assertThat(error).isInstanceOf(IllegalStateException.class)
                .hasMessage(String.format(OrgMemberServiceImpl.MEMBERSHIP_ROLE_NOT_RAISED, USER_ID, ORG_ID, MemberRole.SUPER_ADMIN));
    }

    @Test
    void anInsertThatAnswersNothingFailsInsteadOfCompletingEmpty() {
        insertAnswers(MemberRole.ADMIN, Mono.empty());

        Throwable error = catchThrowable(() -> service.addMemberOrRaiseRole(ORG_ID, USER_ID, MemberRole.ADMIN).block(WAIT));

        say("insert answered nothing: %s", error);
        assertThat(error).isInstanceOf(IllegalStateException.class).hasMessageContaining(USER_ID);
        verify(groupService, never()).getAllUsersGroup(anyString());
    }

    @Test
    void aCollisionWithNoRowToReadFails() {
        insertCollides(MemberRole.SUPER_ADMIN);
        when(biRelationService.getBiRelation(ORG_MEMBER, ORG_ID, USER_ID)).thenReturn(Mono.empty());

        Throwable error = catchThrowable(() -> service.addMemberOrRaiseRole(ORG_ID, USER_ID, MemberRole.SUPER_ADMIN).block(WAIT));

        say("collision, no row: %s", error);
        assertThat(error).isInstanceOf(IllegalStateException.class).hasMessageContaining(USER_ID);
    }

    @Test
    void aCollisionOfTheGroupInsertIsNotTakenForAMembershipCollision() {
        insertAnswers(MemberRole.ADMIN, Mono.just(membership(MemberRole.ADMIN)));
        Group allUsers = new Group();
        allUsers.setId(GROUP_ID);
        when(groupService.getAllUsersGroup(ORG_ID)).thenReturn(Mono.just(allUsers));
        when(groupMemberService.addMember(ORG_ID, GROUP_ID, USER_ID, MemberRole.MEMBER))
                .thenReturn(Mono.error(new DuplicateKeyException("E11000 duplicate key of the group")));

        Throwable error = catchThrowable(() -> service.addMemberOrRaiseRole(ORG_ID, USER_ID, MemberRole.ADMIN).block(WAIT));

        say("group insert collided: %s", error);
        assertThat(error).isInstanceOf(DuplicateKeyException.class);
        verify(biRelationService, never()).updateRelation(eq(ORG_MEMBER), anyString(), anyString(), anyString());
        verify(biRelationService, never()).getBiRelation(eq(ORG_MEMBER), anyString(), anyString());
    }

    /** Every pair of roles: the order is {@code MEMBER < ADMIN < SUPER_ADMIN}. */
    static Stream<Arguments> rolePairs() {
        return Stream.of(
                Arguments.of(MemberRole.MEMBER, MemberRole.MEMBER, true),
                Arguments.of(MemberRole.MEMBER, MemberRole.ADMIN, false),
                Arguments.of(MemberRole.MEMBER, MemberRole.SUPER_ADMIN, false),
                Arguments.of(MemberRole.ADMIN, MemberRole.MEMBER, true),
                Arguments.of(MemberRole.ADMIN, MemberRole.ADMIN, true),
                Arguments.of(MemberRole.ADMIN, MemberRole.SUPER_ADMIN, false),
                Arguments.of(MemberRole.SUPER_ADMIN, MemberRole.MEMBER, true),
                Arguments.of(MemberRole.SUPER_ADMIN, MemberRole.ADMIN, true),
                Arguments.of(MemberRole.SUPER_ADMIN, MemberRole.SUPER_ADMIN, true));
    }

    @ParameterizedTest(name = "{0}.isAtLeast({1}) = {2}")
    @MethodSource("rolePairs")
    void isAtLeastFollowsTheRoleOrder(MemberRole role, MemberRole other, boolean expected) {
        assertThat(role.isAtLeast(other)).isEqualTo(expected);
    }
}
