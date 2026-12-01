package org.lowcoder.api.usermanagement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.lowcoder.api.common.mockuser.WithMockUser.DEFAULT_CURRENT_USER_ID;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.bson.types.ObjectId;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.api.common.InitData;
import org.lowcoder.api.common.mockuser.WithMockUser;
import org.lowcoder.api.usermanagement.view.UpdateRoleRequest;
import org.lowcoder.domain.organization.model.MemberRole;
import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.model.OrganizationState;
import org.lowcoder.domain.organization.service.OrgMemberService;
import org.lowcoder.sdk.constants.FieldName;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.mongodb.core.ReactiveMongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.test.context.ActiveProfiles;

import reactor.test.StepVerifier;

/**
 * A role change through the real {@link OrganizationController} bean and the stored memberships: the only member with
 * role ADMIN keeps it. Each case stores its own organization and memberships and removes them afterwards.
 *
 * <p>Not covered: the HTTP layer and the security filter chain, and two changes at the same moment, which the check
 * does not guard against.
 */
@SpringBootTest
@ActiveProfiles("test")
class OrganizationLastAdminRoleIntegrationTest {

    private static final String LOG_PREFIX = "[OrganizationLastAdminRoleIntegrationTest] ";
    private static final Duration TIMEOUT = Duration.ofSeconds(30);
    private static final String ORG_NAME = "last-admin-it-org";
    private static final String OTHER_USER_ID = "last-admin-it-other";

    @Autowired
    private OrganizationController organizationController;
    @Autowired
    private OrgMemberService orgMemberService;
    @Autowired
    private ReactiveMongoTemplate mongo;
    @Autowired
    private InitData initData;

    private String orgId;
    private final List<String> memberIds = new ArrayList<>();

    @BeforeEach
    void seed() {
        initData.init();
        memberIds.clear();
        orgId = new ObjectId().toHexString();
        Organization organization = Organization.builder().name(ORG_NAME).gid(UUID.randomUUID().toString())
                .state(OrganizationState.ACTIVE).build();
        organization.setId(orgId);
        mongo.save(organization).block(TIMEOUT);
    }

    @AfterEach
    void removeWhatTheCaseStored() {
        memberIds.forEach(userId -> orgMemberService.removeMember(orgId, userId).block(TIMEOUT));
        mongo.remove(Query.query(Criteria.where(FieldName.ID).is(orgId)), Organization.class).block(TIMEOUT);
    }

    private static void say(String format, Object... args) {
        System.out.println(LOG_PREFIX + String.format(format, args));
    }

    private void addMember(String userId, MemberRole role) {
        memberIds.add(userId);
        assertThat(orgMemberService.addMember(orgId, userId, role).block(TIMEOUT)).as("membership added").isTrue();
    }

    private MemberRole storedRole(String userId) {
        MemberRole role = orgMemberService.getOrgMember(orgId, userId).block(TIMEOUT).getRole();
        say("stored role of %s: %s", userId, role);
        return role;
    }

    private StepVerifier.FirstStep<Boolean> changeRole(String userId, MemberRole role) {
        UpdateRoleRequest request = new UpdateRoleRequest();
        request.setUserId(userId);
        request.setRole(role.getValue());
        return StepVerifier.create(organizationController.updateRoleForMember(request, orgId).map(view -> view.getData()));
    }

    private void expectRefused(String userId) {
        changeRole(userId, MemberRole.MEMBER).expectErrorSatisfies(error -> {
            say("demoting %s: %s", userId, error);
            assertThat(error).isInstanceOf(BizException.class);
            assertThat(((BizException) error).getError()).isEqualTo(BizError.LAST_ADMIN_CANNOT_LEAVE_ORG);
        }).verify(TIMEOUT);
    }

    @Test
    @WithMockUser
    void theOnlyAdminCannotDemoteThemselves() {
        addMember(DEFAULT_CURRENT_USER_ID, MemberRole.ADMIN);

        expectRefused(DEFAULT_CURRENT_USER_ID);

        assertThat(storedRole(DEFAULT_CURRENT_USER_ID)).isEqualTo(MemberRole.ADMIN);
    }

    @Test
    @WithMockUser
    void aSuperAdminCannotDemoteTheOnlyAdmin() {
        addMember(DEFAULT_CURRENT_USER_ID, MemberRole.SUPER_ADMIN);
        addMember(OTHER_USER_ID, MemberRole.ADMIN);

        expectRefused(OTHER_USER_ID);

        assertThat(storedRole(OTHER_USER_ID)).isEqualTo(MemberRole.ADMIN);
    }

    @Test
    @WithMockUser
    void oneOfTwoAdminsCanBeDemotedAndThenTheRemainingOneCannot() {
        addMember(DEFAULT_CURRENT_USER_ID, MemberRole.ADMIN);
        addMember(OTHER_USER_ID, MemberRole.ADMIN);

        changeRole(OTHER_USER_ID, MemberRole.MEMBER).expectNext(true).expectComplete().verify(TIMEOUT);
        assertThat(storedRole(OTHER_USER_ID)).isEqualTo(MemberRole.MEMBER);

        expectRefused(DEFAULT_CURRENT_USER_ID);
        assertThat(storedRole(DEFAULT_CURRENT_USER_ID)).isEqualTo(MemberRole.ADMIN);
    }
}
