package org.lowcoder.runner.migrations;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import org.bson.Document;
import org.junit.jupiter.api.Test;
import org.lowcoder.api.ServerApplication;
import org.lowcoder.runner.migrations.job.AddSuperAdminUser;
import org.lowcoder.runner.migrations.job.AddSuperAdminUserImpl;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.test.context.ActiveProfiles;

import com.mongodb.client.MongoCollection;

import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Mono;

/**
 * The order of the super-admin job against the change sets on a new database. The profile is {@code databaseChangelog}
 * (the migration runner runs the whole changelog at start-up, in a database of its own), and the job is wrapped by a bean
 * that records, each time the job starts, how many change sets the history holds as executed. The job starts twice: inside
 * change set 020 and from the start-up runner. On a new database it must start in 020 after the change sets before it, and
 * from the runner after all of them; started earlier (at context creation) it wrote while change set 001 built its
 * indexes.
 */
@SpringBootTest(classes = ServerApplication.class)
@ActiveProfiles("databaseChangelog")
@Import(AddSuperAdminRunnerOrderMongoTest.RecordingJob.class)
@Slf4j
public class AddSuperAdminRunnerOrderMongoTest {

    private static final String TAG = "[AddSuperAdminRunnerOrderMongoTest] ";
    private static final String SUPER_ADMIN_CHANGE_ID = "add-super-admin-user";
    private static final String INIT_INDEXES_CHANGE_ID = "init-indexes";
    private static final String BI_RELATION = "biRelation";

    /** For each start of the job in this context, in order: the number of change sets recorded as executed at that moment. */
    static class JobStarts {
        final List<Long> executedAtStart = Collections.synchronizedList(new ArrayList<>());
    }

    @TestConfiguration
    static class RecordingJob {
        @Bean
        JobStarts jobStarts() {
            return new JobStarts();
        }

        @Bean
        @Primary
        AddSuperAdminUser recordingAddSuperAdminUser(AddSuperAdminUserImpl real, MongoTemplate mongoTemplate, JobStarts starts) {
            return () -> Mono.defer(() -> {
                MongoCollection<Document> history = mongoTemplate.getCollection(MigrationHistory.COLLECTION);
                starts.executedAtStart.add(history.countDocuments(new Document(MigrationHistory.STATE, MigrationHistory.STATE_EXECUTED)));
                return real.addOrUpdateSuperAdmin();
            });
        }
    }

    @Autowired
    private JobStarts jobStarts;

    @Autowired
    private MongoTemplate mongoTemplate;
    @Autowired
    private MigrationRegistry registry;

    @Test
    public void theStartupSetupRunsOnlyAfterEveryChangeSet() {
        List<String> ids = registry.steps().stream().map(MigrationStep::id).toList();
        long beforeChangeSet020 = ids.indexOf(SUPER_ADMIN_CHANGE_ID);
        long all = ids.size();

        log.info("{}executed change sets at each start of the job: {}; expected [{}, {}]", TAG, jobStarts.executedAtStart, beforeChangeSet020, all);

        assertThat(beforeChangeSet020).as("change set 020 is registered").isGreaterThanOrEqualTo(0);
        assertThat(new ArrayList<>(jobStarts.executedAtStart))
                .as("the job starts in change set 020 after the change sets before it, and from the runner after all of them")
                .containsExactly(beforeChangeSet020, all);
    }

    @Test
    public void aFreshStartLeavesOneMembershipPerPairAndNoFailedChangeSet() {
        MongoCollection<Document> history = mongoTemplate.getCollection(MigrationHistory.COLLECTION);
        long failed = history.countDocuments(new Document(MigrationHistory.STATE, MigrationHistory.STATE_FAILED));
        long initIndexes = history.countDocuments(new Document(MigrationHistory.CHANGE_ID, INIT_INDEXES_CHANGE_ID)
                .append(MigrationHistory.STATE, MigrationHistory.STATE_EXECUTED));
        List<Document> repeatedPairs = mongoTemplate.getCollection(BI_RELATION).aggregate(List.of(
                new Document("$group", new Document("_id", new Document("bizType", "$bizType").append("sourceId", "$sourceId").append("targetId", "$targetId"))
                        .append("count", new Document("$sum", 1))),
                new Document("$match", new Document("count", new Document("$gt", 1))))).into(new ArrayList<>());

        log.info("{}failed entries {}, init-indexes executed {}, repeated pairs {}", TAG, failed, initIndexes, repeatedPairs.size());

        assertThat(failed).as("no change set failed").isZero();
        assertThat(initIndexes).as("init-indexes ran to the end").isEqualTo(1);
        assertThat(repeatedPairs).as("no relation pair is written twice").isEmpty();
    }
}
