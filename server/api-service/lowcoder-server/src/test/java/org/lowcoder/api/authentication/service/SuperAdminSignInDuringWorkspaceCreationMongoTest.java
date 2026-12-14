package org.lowcoder.api.authentication.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.lowcoder.infra.birelation.BiRelationBizType.GROUP_MEMBER;
import static org.lowcoder.infra.birelation.BiRelationBizType.ORG_MEMBER;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;

import java.time.Duration;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.bson.Document;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.api.ServerApplication;
import org.lowcoder.api.authentication.util.AuthenticationUtils;
import org.lowcoder.domain.asset.service.AssetRepository;
import org.lowcoder.domain.asset.service.AssetService;
import org.lowcoder.domain.group.model.Group;
import org.lowcoder.domain.group.service.GroupService;
import org.lowcoder.domain.organization.model.MemberRole;
import org.lowcoder.domain.organization.model.Organization;
import org.lowcoder.domain.organization.repository.OrganizationRepository;
import org.lowcoder.domain.organization.service.OrgMemberService;
import org.lowcoder.domain.organization.service.OrganizationServiceImpl;
import org.lowcoder.domain.user.model.User;
import org.lowcoder.domain.user.repository.UserRepository;
import org.lowcoder.infra.birelation.BiRelation;
import org.lowcoder.infra.birelation.BiRelationBizType;
import org.lowcoder.infra.birelation.BiRelationService;
import org.lowcoder.infra.mongo.MongoUpsertHelper;
import org.lowcoder.runner.init.AddSuperAdminRunner;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.dynamic.ConfigCenter;
import org.lowcoder.sdk.constants.WorkspaceMode;
import org.mockito.AdditionalAnswers;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.mongodb.core.ReactiveMongoTemplate;
import org.springframework.data.mongodb.core.index.CompoundIndexDefinition;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import reactor.core.publisher.Mono;

/**
 * The super admin's own sign-in in ENTERPRISE mode while its first workspace is being created, against the MongoDB test
 * container. In that mode a sign-in joins the first active workspace as a plain member ({@code onUserLogin} ->
 * {@code tryAddOrgMember}); when it reads between the workspace's save and the creator's own membership step, the same
 * (workspace, creator) pair is written twice while no unique index exists, and the unique index of the first change set
 * then cannot be built. The real {@code onUserLogin} is run at that point: a {@code GroupService} wrapper answers
 * {@code createDevGroup}, the step between the two, with the sign-in first.
 *
 * <p>Isolation: the class has a context and database of its own (extra property); its collections are emptied before every
 * test and the workspace mode is restored after it. The start-up job is replaced by a mock so that it writes nothing here.
 */
@SpringBootTest(classes = ServerApplication.class)
@ActiveProfiles("test")
@TestPropertySource(properties = "sign_in_during_creation.context=true")
class SuperAdminSignInDuringWorkspaceCreationMongoTest {

    private static final String TAG = "[SuperAdminSignInDuringWorkspaceCreationMongoTest] ";
    private static final Duration TIMEOUT = Duration.ofMinutes(2);
    private static final String PAIR_INDEX = "biztype_sourceid_targetid_uniq";
    private static final String SOURCE_EMAIL = "EMAIL";

    @MockitoBean
    private AddSuperAdminRunner addSuperAdminRunner;
    @Autowired
    private ReactiveMongoTemplate mongo;
    @Autowired
    private AuthenticationApiServiceImpl authenticationApiService;
    @Autowired
    private UserRepository userRepository;
    @Autowired
    private AssetRepository assetRepository;
    @Autowired
    private AssetService assetService;
    @Autowired
    private OrgMemberService orgMemberService;
    @Autowired
    private MongoUpsertHelper mongoUpsertHelper;
    @Autowired
    private OrganizationRepository organizationRepository;
    @Autowired
    private GroupService groupService;
    @Autowired
    private ApplicationContext applicationContext;
    @Autowired
    private CommonConfig commonConfig;
    @Autowired
    private ConfigCenter configCenter;
    @Autowired
    private BiRelationService biRelationService;

    private WorkspaceMode originalMode;
    private String originalEnterpriseOrgId;

    @BeforeEach
    void emptyTheCollectionsAndSetEnterpriseMode() {
        dropPairIndex();
        mongo.remove(new Query(), BiRelation.class).block(TIMEOUT);
        mongo.remove(new Query(), Organization.class).block(TIMEOUT);
        mongo.remove(new Query(), Group.class).block(TIMEOUT);
        mongo.remove(new Query(), User.class).block(TIMEOUT);
        originalMode = commonConfig.getWorkspace().getMode();
        originalEnterpriseOrgId = commonConfig.getWorkspace().getEnterpriseOrgId();
        commonConfig.getWorkspace().setMode(WorkspaceMode.ENTERPRISE);
        commonConfig.getWorkspace().setEnterpriseOrgId(null);
    }

    @AfterEach
    void restoreTheConfiguration() {
        dropPairIndex();
        commonConfig.getWorkspace().setMode(originalMode);
        commonConfig.getWorkspace().setEnterpriseOrgId(originalEnterpriseOrgId);
    }

    private void buildPairIndex() {
        mongo.indexOps(BiRelation.class).createIndex(new CompoundIndexDefinition(new Document("bizType", 1).append("sourceId", 1).append("targetId", 1))
                .unique().named(PAIR_INDEX)).block(TIMEOUT);
    }

    private void dropPairIndex() {
        mongo.indexOps(BiRelation.class).dropIndex(PAIR_INDEX).onErrorResume(error -> Mono.empty()).block(TIMEOUT);
    }

    /** An {@code OrganizationServiceImpl} whose {@code createDevGroup}, the step between the group and the creator's membership, first runs the creator's sign-in. */
    private OrganizationServiceImpl organizationServiceWithASignInBetween(User creator, AtomicInteger membershipRowsAfterSignIn) {
        GroupService hooked = mock(GroupService.class, AdditionalAnswers.delegatesTo(groupService));
        doAnswer(call -> {
            String orgId = call.getArgument(0);
            Mono<Void> signIn = authenticationApiService.onUserLogin(null, creator, SOURCE_EMAIL, null)
                    .contextWrite(ReactiveSecurityContextHolder.withAuthentication(AuthenticationUtils.toAuthentication(creator)))
                    .onErrorResume(error -> {
                        System.out.println(TAG + "the sign-in's later step answered " + error);
                        return Mono.empty();
                    });
            // the rows the sign-in left, read when it ended: the test proves the sign-in reached its membership write
            Mono<Void> countRows = Mono.defer(() -> mongo.count(Query.query(Criteria.where("bizType").is(ORG_MEMBER).and("targetId").is(creator.getId())), BiRelation.class)
                    .doOnNext(count -> membershipRowsAfterSignIn.set(count.intValue())).then());
            return Mono.defer(() -> signIn.then(countRows).then(groupService.createDevGroup(orgId)));
        }).when(hooked).createDevGroup(anyString());
        return new OrganizationServiceImpl(userRepository, assetRepository, assetService, orgMemberService, mongoUpsertHelper,
                organizationRepository, hooked, applicationContext, commonConfig, configCenter, biRelationService);
    }

    private User saveCreator() {
        return mongo.save(User.builder().name("creator-" + UUID.randomUUID()).superAdmin(true).build()).block(TIMEOUT);
    }

    private List<BiRelation> rowsOf(BiRelationBizType type, String userId) {
        Query query = Query.query(Criteria.where("bizType").is(type).and("targetId").is(userId));
        return mongo.find(query, BiRelation.class).collectList().block(TIMEOUT).stream()
                .sorted(Comparator.comparing(BiRelation::getCreatedAt).thenComparing(BiRelation::getId)).toList();
    }

    /** Without the index nothing refuses the second write: both rows exist, and the first change set's index cannot be built over them. */
    @Test
    void theSuperAdminSignInWritesASecondMembershipThatTheIndexBuildRefuses() {
        User creator = saveCreator();
        AtomicInteger rowsAfterSignIn = new AtomicInteger(-1);
        OrganizationServiceImpl service = organizationServiceWithASignInBetween(creator, rowsAfterSignIn);

        Organization created = service.create(Organization.builder().name("first").gid(UUID.randomUUID().toString()).build(), creator.getId(), true).block(TIMEOUT);

        List<BiRelation> orgRows = rowsOf(ORG_MEMBER, creator.getId());
        List<BiRelation> groupRows = rowsOf(GROUP_MEMBER, creator.getId());
        System.out.println(TAG + "organization " + (created == null ? null : created.getId()) + ": roles " + orgRows.stream().map(BiRelation::getRelation).toList()
                + ", group rows " + groupRows.size());
        assertThat(rowsAfterSignIn.get()).as("the sign-in wrote its membership row before the creator's step").isEqualTo(1);
        assertThat(orgRows).extracting(BiRelation::getRelation).containsExactlyInAnyOrder(MemberRole.MEMBER.getValue(), MemberRole.SUPER_ADMIN.getValue());
        assertThat(groupRows).as("the all-users group row of both writes").hasSize(2);
        assertThrows(DuplicateKeyException.class, this::buildPairIndex);
    }

    /** With the index the creator's step finds the sign-in's row and raises its role: one row of the creator's role, one group row, no failure. */
    @Test
    void withTheIndexTheSignInLeavesOneMembershipWithTheCreatorRole() {
        buildPairIndex();
        User creator = saveCreator();
        AtomicInteger rowsAfterSignIn = new AtomicInteger(-1);
        OrganizationServiceImpl service = organizationServiceWithASignInBetween(creator, rowsAfterSignIn);

        Organization created = service.create(Organization.builder().name("first").gid(UUID.randomUUID().toString()).build(), creator.getId(), true).block(TIMEOUT);

        List<BiRelation> orgRows = rowsOf(ORG_MEMBER, creator.getId());
        List<BiRelation> groupRows = rowsOf(GROUP_MEMBER, creator.getId());
        System.out.println(TAG + "organization " + (created == null ? null : created.getId()) + " with the index: roles "
                + orgRows.stream().map(BiRelation::getRelation).toList() + ", group rows " + groupRows.size());
        assertThat(created).isNotNull();
        assertThat(rowsAfterSignIn.get()).as("the sign-in wrote its membership row before the creator's step").isEqualTo(1);
        assertThat(orgRows).extracting(BiRelation::getRelation).containsExactly(MemberRole.SUPER_ADMIN.getValue());
        assertThat(groupRows).hasSize(1);
    }
}
