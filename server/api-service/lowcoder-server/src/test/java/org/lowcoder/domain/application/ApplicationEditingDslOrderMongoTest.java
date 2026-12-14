package org.lowcoder.domain.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.bson.Document;
import org.bson.RawBsonDocument;
import org.bson.codecs.DocumentCodec;
import org.bson.types.ObjectId;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.lowcoder.api.ServerApplication;
import org.lowcoder.domain.application.model.Application;
import org.lowcoder.domain.application.model.EditingDslSaveMarker;
import org.lowcoder.domain.application.service.ApplicationService;
import org.lowcoder.sdk.util.JsonUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.mongodb.core.ReactiveMongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.test.context.ActiveProfiles;

import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

/**
 * {@code ApplicationService#updateEditingDslInOrder} against the MongoDB test container: a DSL save is written only when no
 * save of the same session with a higher number is among the last {@value #KEPT_SAVES} marked saves of the application. Each
 * case stores its own application through {@code create}, reads the DSL back with {@code findById} and the raw document
 * with the template.
 *
 * <p>Limits: the two races run on the parallel scheduler; a pass does not prove the two updates interleaved in a given round,
 * the filter of the write is what guarantees it (the guard is removed once to see these rows fail). The container is the
 * repository's pinned MongoDB image.
 */
@SpringBootTest(classes = ServerApplication.class)
@ActiveProfiles("test")
class ApplicationEditingDslOrderMongoTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(30);
    private static final String LOG_PREFIX = "[ApplicationEditingDslOrderMongoTest] ";
    private static final String VISITOR = "editing-dsl-order-visitor";
    private static final String ORGANIZATION = "editing-dsl-order-org";
    private static final String APPLICATION_NAME = "editing-dsl-order-app";
    private static final String APPLICATION_COLLECTION = "application";
    private static final String SAVES_FIELD = "editingDslSaves";
    private static final String SESSION_FIELD = "session";
    private static final String SEQUENCE_FIELD = "sequence";
    private static final String DSL_KEY = "marker";
    private static final int KEPT_SAVES = 100;
    private static final int RACE_ROUNDS = 20;

    @Autowired
    private ApplicationService applicationService;
    @Autowired
    private ReactiveMongoTemplate mongo;

    private static String session() {
        return UUID.randomUUID().toString();
    }

    private static Map<String, Object> dsl(String label) {
        Map<String, Object> dsl = new HashMap<>();
        dsl.put(DSL_KEY, label);
        return dsl;
    }

    private Application createApplication() {
        Application application = Application.builder().name(APPLICATION_NAME).organizationId(ORGANIZATION)
                .editingApplicationDSL(dsl("initial")).build();
        return applicationService.create(application, VISITOR).block(TIMEOUT);
    }

    private Mono<Boolean> save(String applicationId, String session, long sequence, String label) {
        Application partial = Application.builder().editingApplicationDSL(dsl(label)).build();
        return applicationService.updateEditingDslInOrder(applicationId, partial, new EditingDslSaveMarker(session, sequence));
    }

    private boolean saved(String applicationId, String session, long sequence, String label) {
        Boolean written = save(applicationId, session, sequence, label).block(TIMEOUT);
        System.out.println(LOG_PREFIX + "save session=" + session.substring(0, 8) + " sequence=" + sequence + " dsl=" + label + " -> " + written);
        return Boolean.TRUE.equals(written);
    }

    private String storedDsl(String applicationId) {
        Application stored = applicationService.findById(applicationId).block(TIMEOUT);
        return (String) stored.getEditingApplicationDSL().get(DSL_KEY);
    }

    private Document rawApplication(String applicationId) {
        return mongo.findOne(new Query(Criteria.where("_id").is(new ObjectId(applicationId))), Document.class, APPLICATION_COLLECTION)
                .block(TIMEOUT);
    }

    private List<Document> storedSaves(String applicationId) {
        List<Document> saves = rawApplication(applicationId).getList(SAVES_FIELD, Document.class);
        return saves == null ? List.of() : saves;
    }

    private static Document entry(String session, long sequence) {
        return new Document(SESSION_FIELD, session).append(SEQUENCE_FIELD, sequence);
    }

    @Test
    void anOlderSaveOfTheSameSessionAfterANewerOneIsNotWritten() {
        String applicationId = createApplication().getId();
        String s = session();

        assertThat(saved(applicationId, s, 2, "dsl2")).isTrue();
        assertThat(saved(applicationId, s, 1, "dsl1")).isFalse();

        System.out.println(LOG_PREFIX + "stored " + storedDsl(applicationId));
        assertThat(storedDsl(applicationId)).isEqualTo("dsl2");
    }

    @Test
    void theSameSaveAgainIsWrittenAgain() {
        String applicationId = createApplication().getId();
        String s = session();

        assertThat(saved(applicationId, s, 2, "dsl2")).isTrue();
        assertThat(saved(applicationId, s, 2, "dsl2")).isTrue();

        assertThat(storedDsl(applicationId)).isEqualTo("dsl2");
    }

    @Test
    void anotherSessionInBetweenKeepsTheOrderOfTheFirst() {
        String applicationId = createApplication().getId();
        String s = session();
        String t = session();

        assertThat(saved(applicationId, s, 2, "dsl2")).isTrue();
        assertThat(saved(applicationId, t, 1, "dsl3")).isTrue();
        assertThat(saved(applicationId, s, 1, "dsl1")).as("the older save of S, after T saved in between").isFalse();
        assertThat(storedDsl(applicationId)).isEqualTo("dsl3");

        assertThat(saved(applicationId, s, 3, "dsl4")).isTrue();
        System.out.println(LOG_PREFIX + "stored " + storedDsl(applicationId));
        assertThat(storedDsl(applicationId)).as("last write wins between sessions").isEqualTo("dsl4");
    }

    @Test
    void anUnmarkedWriteKeepsTheSaves() {
        String applicationId = createApplication().getId();
        String s = session();
        assertThat(saved(applicationId, s, 2, "dsl2")).isTrue();
        List<Document> before = storedSaves(applicationId);

        Boolean written = applicationService.updateById(applicationId, Application.builder().editingApplicationDSL(dsl("dsl5")).build())
                .block(TIMEOUT);

        System.out.println(LOG_PREFIX + "unmarked write -> " + written + ", saves " + storedSaves(applicationId));
        assertThat(written).isTrue();
        assertThat(storedDsl(applicationId)).isEqualTo("dsl5");
        assertThat(storedSaves(applicationId)).isEqualTo(before);
        assertThat(saved(applicationId, s, 1, "dsl1")).isFalse();
    }

    @Test
    void anApplicationWithoutSavesTakesTheFirstMarkedSave() {
        String applicationId = createApplication().getId();
        String s = session();
        assertThat(rawApplication(applicationId).get(SAVES_FIELD)).isNull();

        assertThat(saved(applicationId, s, 1, "dsl1")).isTrue();

        System.out.println(LOG_PREFIX + "saves " + storedSaves(applicationId));
        assertThat(storedSaves(applicationId)).containsExactly(entry(s, 1));
    }

    @Test
    void thePartialWritersKeepTheDslAndTheSaves() {
        String applicationId = createApplication().getId();
        String s = session();
        assertThat(saved(applicationId, s, 2, "dsl2")).isTrue();
        List<Document> before = storedSaves(applicationId);

        assertThat(applicationService.updateLastEditedAt(applicationId, Instant.now(), VISITOR).block(TIMEOUT)).isTrue();
        assertThat(applicationService.updateEditState(applicationId, true).block(TIMEOUT)).isTrue();
        assertThat(applicationService.setApplicationPublicToAll(applicationId, true).block(TIMEOUT)).isTrue();
        assertThat(applicationService.setApplicationPublicToMarketplace(applicationId, true).block(TIMEOUT)).isTrue();

        System.out.println(LOG_PREFIX + "after the partial writers: dsl " + storedDsl(applicationId) + ", saves " + storedSaves(applicationId));
        assertThat(storedDsl(applicationId)).isEqualTo("dsl2");
        assertThat(storedSaves(applicationId)).isEqualTo(before);
    }

    @Test
    void aMarkedSaveLeavesTheOtherFields() {
        Application created = createApplication();
        String applicationId = created.getId();
        applicationService.setApplicationPublicToAll(applicationId, true).block(TIMEOUT);

        assertThat(saved(applicationId, session(), 1, "dsl1")).isTrue();

        Application stored = applicationService.findById(applicationId).block(TIMEOUT);
        String json = JsonUtils.toJson(stored);
        System.out.println(LOG_PREFIX + "name=" + stored.getName() + " publicToAll=" + stored.isPublicToAll()
                + " organizationId=" + stored.getOrganizationId() + " carries the saves in its JSON: " + json.contains(SAVES_FIELD));
        assertThat(stored.getName()).isEqualTo(APPLICATION_NAME);
        assertThat(stored.isPublicToAll()).isTrue();
        assertThat(stored.getOrganizationId()).isEqualTo(ORGANIZATION);
        assertThat(json).doesNotContain(SAVES_FIELD);
    }

    /** Catches: the order condition not being part of the write itself (a check before the write would let both through). */
    @RepeatedTest(RACE_ROUNDS)
    void twoSavesOfOneSessionAtOnceLeaveTheNewer() {
        String applicationId = createApplication().getId();
        String s = session();

        var answers = Mono.zip(
                save(applicationId, s, 1, "dsl1").subscribeOn(Schedulers.parallel()),
                save(applicationId, s, 2, "dsl2").subscribeOn(Schedulers.parallel())).block(TIMEOUT);

        System.out.println(LOG_PREFIX + "race: n=" + answers.getT1() + " n+1=" + answers.getT2() + " stored " + storedDsl(applicationId));
        assertThat(answers.getT2()).as("the newer save is always written").isTrue();
        assertThat(storedDsl(applicationId)).isEqualTo("dsl2");
    }

    /** The limit of the kept entries at its edge: 100 other saves push the session's mark out, then its older request is written. */
    @Test
    void theSavesKeepTheLast100AndThenForgetASession() {
        String applicationId = createApplication().getId();
        String s = session();
        assertThat(saved(applicationId, s, 5, "dsl5")).isTrue();
        for (int i = 1; i < KEPT_SAVES; i++) {
            assertThat(Boolean.TRUE.equals(save(applicationId, session(), 1, "other" + i).block(TIMEOUT))).isTrue();
        }

        assertThat(storedSaves(applicationId)).hasSize(KEPT_SAVES);
        assertThat(saved(applicationId, s, 4, "dsl4")).as("99 other saves: the mark of S is still kept").isFalse();

        assertThat(Boolean.TRUE.equals(save(applicationId, session(), 1, "other" + KEPT_SAVES).block(TIMEOUT))).isTrue();
        List<Document> kept = storedSaves(applicationId);
        int bsonBytes = new RawBsonDocument(new Document(SAVES_FIELD, kept), new DocumentCodec()).getByteBuffer().remaining();
        System.out.println(LOG_PREFIX + "entries kept " + kept.size() + ", BSON size of the array " + bsonBytes + " bytes");
        assertThat(kept).hasSize(KEPT_SAVES);
        assertThat(kept).as("the entry of S left").noneMatch(e -> s.equals(e.getString(SESSION_FIELD)));
        assertThat(saved(applicationId, s, 4, "dsl4")).as("the limit: S is forgotten, its older request is written").isTrue();
    }

    /** Catches: the write racing a save of another session letting the older save of the first session through. */
    @RepeatedTest(RACE_ROUNDS)
    void aLateSaveRacingAnotherSessionIsRefused() {
        String applicationId = createApplication().getId();
        String s = session();
        String t = session();
        assertThat(saved(applicationId, s, 2, "dsl2")).isTrue();

        var answers = Mono.zip(
                save(applicationId, t, 1, "dsl3").subscribeOn(Schedulers.parallel()),
                save(applicationId, s, 1, "dsl1").subscribeOn(Schedulers.parallel())).block(TIMEOUT);

        System.out.println(LOG_PREFIX + "race: T/1=" + answers.getT1() + " S/1=" + answers.getT2() + " stored " + storedDsl(applicationId));
        assertThat(answers.getT1()).isTrue();
        assertThat(answers.getT2()).isFalse();
        assertThat(storedDsl(applicationId)).isEqualTo("dsl3");
    }

    @Test
    void aMarkedSaveToARemovedDocumentAnswersFalseAndCreatesNone() {
        String applicationId = createApplication().getId();
        Long removed = mongo.remove(new Query(Criteria.where("_id").is(new ObjectId(applicationId))), APPLICATION_COLLECTION)
                .map(result -> result.getDeletedCount()).block(TIMEOUT);
        assertThat(removed).isEqualTo(1L);

        assertThat(saved(applicationId, session(), 1, "dsl1")).isFalse();

        Long remaining = mongo.count(new Query(Criteria.where("_id").is(new ObjectId(applicationId))), APPLICATION_COLLECTION).block(TIMEOUT);
        System.out.println(LOG_PREFIX + "documents with the removed id afterwards: " + remaining);
        assertThat(remaining).isZero();
    }
}
