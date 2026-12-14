package org.lowcoder.infra.mongo;

import com.mongodb.BasicDBObject;
import com.mongodb.DBObject;
import com.mongodb.client.model.UpdateOneModel;
import com.mongodb.client.model.UpdateOptions;
import org.apache.commons.collections4.CollectionUtils;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.lowcoder.sdk.constants.FieldName;
import org.lowcoder.sdk.constants.GlobalContext;
import org.lowcoder.sdk.event.BeforeSaveEvent;
import org.lowcoder.sdk.models.HasIdAndAuditing;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.mongodb.core.ReactiveMongoTemplate;
import org.springframework.data.mongodb.core.convert.MongoConverter;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.util.context.ContextView;

import java.time.Instant;
import java.util.Collection;
import java.util.Map;

@Component
public class MongoUpsertHelper {

    @Autowired
    private ReactiveMongoTemplate reactiveMongoTemplate;

    @Autowired
    private MongoConverter mongoConverter;

    @Autowired
    private ApplicationEventPublisher applicationEventPublisher;

    public <T extends HasIdAndAuditing> Mono<Boolean> updateById(T partialResource, String id) {
        return update(partialResource, FieldName.guessFieldNameFromId(id), id);
    }

    public <T extends HasIdAndAuditing> Mono<Boolean> update(T partialResource, String uniqueKeyName, String uniqueKeyValue) {
        Query query = new Query(Criteria.where(uniqueKeyName).is(uniqueKeyValue));
        return update(partialResource, query);
    }

    public <T> Mono<Boolean> remove(Query query, Class<T> tClass) {
        return reactiveMongoTemplate.remove(query, tClass)
                .map(deleteResult -> deleteResult.getDeletedCount() > 0);
    }

    /**
     * Besides the input partialResource, we will update the UpdateAt, ModifiedBy fields of the resource.
     *
     * @see #updatePurely(HasIdAndAuditing, Query) for purely update.
     */
    public <T extends HasIdAndAuditing> Mono<Boolean> update(T partialResource, Query query) {
        return updateAndUnset(partialResource, query);
    }

    /**
     * Like {@link #update(HasIdAndAuditing, Query)}, and also removes the given fields from the matched document. A field
     * cannot be cleared by leaving it null in the partial resource, because only its non-null fields are written (BF-064).
     * The field names are the names stored in the document (for a property without {@code @Field}, its name).
     */
    public <T extends HasIdAndAuditing> Mono<Boolean> updateAndUnset(T partialResource, Query query, String... fieldsToUnset) {
        return Mono.deferContextual(ctx -> Mono.just(stampedUpdate(partialResource, ctx, fieldsToUnset)))
                .flatMap(updateData -> reactiveMongoTemplate.updateFirst(query, updateData, partialResource.getClass()))
                .map(updateResult -> updateResult.getModifiedCount() > 0);
    }

    /**
     * Like {@link #update(HasIdAndAuditing, Query)}, and also appends {@code entry} to the array {@code arrayField} of the
     * matched document in the same write, keeping only the last {@code keptEntries} entries (the oldest leave first). A
     * condition that must hold at the moment of the write (for example that the array holds no entry that forbids it) belongs
     * in {@code query}: the match and the write are one document operation. Answers whether the query matched a document
     * (not whether anything changed: the append changes every matched document); a query that matches none writes nothing.
     *
     * <p>Limit: {@code arrayField} must not be a property of {@code T}: a partial that sets it would {@code $set} and
     * {@code $push} one field, which MongoDB refuses.
     */
    public <T extends HasIdAndAuditing> Mono<Boolean> updateAndAppend(T partialResource, Query query, String arrayField, Object entry,
            int keptEntries) {
        return Mono.deferContextual(ctx -> {
                    Update update = stampedUpdate(partialResource, ctx);
                    update.push(arrayField).slice(-keptEntries).each(entry);
                    return Mono.just(update);
                })
                .flatMap(updateData -> reactiveMongoTemplate.updateFirst(query, updateData, partialResource.getClass()))
                .map(updateResult -> updateResult.getMatchedCount() > 0);
    }

    /** Stamps the audit fields of the partial, publishes it to the before-save listeners and converts it to a {@code $set}. */
    private <T extends HasIdAndAuditing> Update stampedUpdate(T partialResource, ContextView ctx, String... fieldsToUnset) {
        partialResource.setUpdatedAt(Instant.now());
        partialResource.setModifiedBy(ctx.getOrDefault(GlobalContext.VISITOR_ID, GlobalContext.SYSTEM_USER_ID));
        applicationEventPublisher.publishEvent(new BeforeSaveEvent<>(partialResource));
        Update update = convertToUpdate(partialResource);
        for (String field : fieldsToUnset) {
            update.unset(field);
        }
        return update;
    }

    public <T extends HasIdAndAuditing> Mono<Boolean> updatePurely(T partialResource, String id) {
        Query query = new Query(Criteria.where(FieldName.guessFieldNameFromId(id)).is(id));
        return updatePurely(partialResource, query);
    }

    /**
     * will only update the input partialResource by query.
     *
     * @see #update(HasIdAndAuditing, Query) for more update.
     */
    public <T extends HasIdAndAuditing> Mono<Boolean> updatePurely(T partialResource, Query query) {
        return Mono.just(convertToUpdate(partialResource))
                .flatMap(updateData -> reactiveMongoTemplate.updateFirst(query, updateData, partialResource.getClass()))
                .map(updateResult -> updateResult.getModifiedCount() > 0);
    }

    /**
     * reactiveMongoTemplate#upsert is not used because createdAt/createdBy/updatedAt/updatedBy params cannot be set here
     */
    @SuppressWarnings("unchecked")
    public <T extends HasIdAndAuditing> Mono<T> upsertWithAuditingParams(T newResource, String uniqueKeyName, String uniqueKeyValue) {
        Query query = new Query(Criteria.where(uniqueKeyName).is(uniqueKeyValue));
        return reactiveMongoTemplate.findOne(query, (Class<T>) newResource.getClass())
                .flatMap(existingResource -> {
                    newResource.setId(existingResource.getId());
                    newResource.setCreatedAt(existingResource.getCreatedAt());
                    newResource.setCreatedBy(existingResource.getCreatedBy());
                    return reactiveMongoTemplate.save(newResource);
                })
                .switchIfEmpty(Mono.defer(() -> reactiveMongoTemplate.save(newResource)));
    }

    /**
     * reactiveMongoTemplate#upsert is not used because createdAt/createdBy/updatedAt/updatedBy params cannot be set here
     */
    @SuppressWarnings("unchecked")
    public <T extends HasIdAndAuditing> Mono<T> upsertWithAuditingParams(T newResource, Criteria criteria) {
        return reactiveMongoTemplate.findOne(new Query(criteria), (Class<T>) newResource.getClass())
                .flatMap(existingResource -> {
                    newResource.setId(existingResource.getId());
                    newResource.setCreatedAt(existingResource.getCreatedAt());
                    newResource.setCreatedBy(existingResource.getCreatedBy());
                    return reactiveMongoTemplate.save(newResource);
                })
                .switchIfEmpty(Mono.defer(() -> reactiveMongoTemplate.save(newResource)));
    }

    /**
     * used for createdAt/createdBy/updatedAt/updatedBy is not required
     */
    public <T> Mono<Boolean> upsert(T newResource, String uniqueKeyName, String uniqueKeyValue) {
        return upsert(newResource, Criteria.where(uniqueKeyName).is(uniqueKeyValue));
    }

    public Mono<Boolean> upsert(Update update, String uniqueKeyName, String uniqueKeyValue, Class<?> collection) {
        return upsert(update, Criteria.where(uniqueKeyName).is(uniqueKeyValue), collection);
    }

    public <T> Mono<Boolean> upsert(T newResource, Criteria criteria) {
        Update update = convertToUpdate(newResource);
        return upsert(update, criteria, newResource.getClass());
    }

    /**
     * Applies {@code update} to the first document {@code criteria} matches, or inserts one, and answers whether a document
     * was written: true for an insert and for a change, false for a match that the update leaves as it was (BF-134: an
     * insert answered false, since only the modified count was read). The other upsert overloads answer the same.
     */
    public Mono<Boolean> upsert(Update update, Criteria criteria, Class<?> collection) {
        return reactiveMongoTemplate.upsert(new Query(criteria), update, collection)
                .map(updateResult -> updateResult.getModifiedCount() > 0 || updateResult.getUpsertedId() != null);
    }

    @SuppressWarnings("unchecked")
    private Update convertToUpdate(Object resource) {
        Update updateObj = new Update();
        BasicDBObject basicDBObject = new BasicDBObject();
        mongoConverter.write(resource, basicDBObject);
        Map<String, Object> updateMap = ((DBObject) basicDBObject).toMap();
        updateMap.forEach(updateObj::set);
        return updateObj;
    }

    public <T extends HasIdAndAuditing> Mono<Boolean> bulkUpdate(Collection<PartialResourceWithId<T>> partialResourceWithIds) {
        if (CollectionUtils.isEmpty(partialResourceWithIds)) {
            return Mono.empty();
        }
        var operations = partialResourceWithIds.stream().map(partialResourceWithId -> {
            BasicDBObject doc = new BasicDBObject();
            mongoConverter.write(partialResourceWithId.partialResource, doc);
            var filter = new Document("_id", new ObjectId(partialResourceWithId.id));
            return new UpdateOneModel<Document>(filter, new Document("$set", doc), new UpdateOptions().upsert(false));
        }).toList();
        return reactiveMongoTemplate.getCollection(reactiveMongoTemplate.getCollectionName(partialResourceWithIds.iterator().next().partialResource.getClass()))
                .flatMap(collection -> Mono.from(collection.bulkWrite(operations)))
                .map(bulkWriteResult -> bulkWriteResult.getModifiedCount() > 0);
    }

    public record PartialResourceWithId<T>(T partialResource, String id) {
    }

}
