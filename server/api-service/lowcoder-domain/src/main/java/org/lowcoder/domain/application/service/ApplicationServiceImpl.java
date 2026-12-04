package org.lowcoder.domain.application.service;


import static org.lowcoder.domain.application.ApplicationUtil.getDependentModulesFromDsl;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.bson.Document;
import org.lowcoder.domain.application.model.Application;
import org.lowcoder.domain.application.model.ApplicationVersion;
import org.lowcoder.domain.application.model.ApplicationRequestType;
import org.lowcoder.domain.application.model.ApplicationStatus;
import org.lowcoder.domain.application.model.EditingDslSaveMarker;
import org.lowcoder.domain.application.repository.ApplicationRepository;
import org.lowcoder.domain.permission.model.ResourceRole;
import org.lowcoder.domain.permission.model.ResourceType;
import org.lowcoder.domain.permission.service.ResourcePermissionService;
import org.lowcoder.domain.user.repository.UserRepository;
import org.lowcoder.domain.util.IdGidOrSlugLookup;
import org.lowcoder.domain.util.IdOrGidLookup;
import org.lowcoder.domain.util.SlugUtils;
import org.lowcoder.infra.annotation.NonEmptyMono;
import org.lowcoder.infra.mongo.MongoUpsertHelper;
import org.lowcoder.sdk.constants.FieldName;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.lowcoder.sdk.models.HasIdAndAuditing;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Service;

import com.google.common.collect.Lists;
import com.google.common.collect.Sets;

import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

@RequiredArgsConstructor
@Service
@Slf4j
public class ApplicationServiceImpl implements ApplicationService {

    private static final String CANT_FIND_APPLICATION = "CANT_FIND_APPLICATION";

    /**
     * The array of the application document that holds the last marked saves, as {@code {session, sequence}} entries. It is
     * not a property of {@link Application}: only {@link #updateEditingDslInOrder} writes it and only that write's filter
     * reads it, so no JSON answer or request carries it and no entity read or partial write touches it.
     */
    static final String EDITING_DSL_SAVES = "editingDslSaves";
    static final String EDITING_DSL_SAVE_SESSION = "session";
    static final String EDITING_DSL_SAVE_SEQUENCE = "sequence";
    static final int EDITING_DSL_SAVES_KEPT = 100;

    private final MongoUpsertHelper mongoUpsertHelper;
    private final ResourcePermissionService resourcePermissionService;
    private final ApplicationRepository repository;
    private final UserRepository userRepository;
    private final ApplicationRecordService applicationRecordService;

    @Override
    public Mono<Application> findById(String id) {
        if (id == null) {
            return Mono.error(new BizException(BizError.INVALID_PARAMETER, "INVALID_PARAMETER", FieldName.ID));
        }

        return repository.findByIdWithDsl(id)
                .switchIfEmpty(Mono.error(new BizException(BizError.NO_RESOURCE_FOUND, CANT_FIND_APPLICATION, id)));
    }

    /**
     * The application a key names, as {@link IdGidOrSlugLookup#find} decides: by gid for a key with a hyphen, else by object id,
     * and only then by slug, a slug exactly one application has (NEW-78: the slug came first, so the application whose slug
     * equalled another application's object id or gid was answered for it, to the permission check's organization lookup, the
     * application events and the status checks among others). A null key is INVALID_PARAMETER, as before; a blank key, a key
     * that names nothing and a slug several applications share are NO_RESOURCE_FOUND with CANT_FIND_APPLICATION. Limits: the
     * slug lookup is global, not scoped to an organization; no index makes slugs unique (NEW-87); the gid lookup takes the
     * first match; the answer is not filtered by status, as before.
     */
    @Override
    public Mono<Application> findByIdWithoutDsl(String id) {
        if (id == null) {
            return Mono.error(new BizException(BizError.INVALID_PARAMETER, "INVALID_PARAMETER", FieldName.ID));
        }

        return IdGidOrSlugLookup.find(id, repository::findById, repository::findByGid, repository::findBySlug,
                        () -> new BizException(BizError.NO_RESOURCE_FOUND, CANT_FIND_APPLICATION, id))
                .switchIfEmpty(Mono.error(new BizException(BizError.NO_RESOURCE_FOUND, CANT_FIND_APPLICATION, id)));
    }

    @Override
    public Mono<Boolean> updateById(String applicationId, Application application) {
        if (applicationId == null) {
            return Mono.error(new BizException(BizError.INVALID_PARAMETER, "INVALID_PARAMETER", FieldName.ID));
        }

        return mongoUpsertHelper.updateById(application, applicationId);
    }

    @Override
    public Mono<Boolean> updateEditingDslInOrder(String applicationId, Application update, EditingDslSaveMarker marker) {
        if (applicationId == null) {
            return Mono.error(new BizException(BizError.INVALID_PARAMETER, "INVALID_PARAMETER", FieldName.ID));
        }
        Query notBehindASaveOfTheSession = new Query(Criteria.where(FieldName.guessFieldNameFromId(applicationId)).is(applicationId)
                .and(EDITING_DSL_SAVES).not().elemMatch(Criteria.where(EDITING_DSL_SAVE_SESSION).is(marker.session())
                        .and(EDITING_DSL_SAVE_SEQUENCE).gt(marker.sequence())));
        Document entry = new Document(EDITING_DSL_SAVE_SESSION, marker.session()).append(EDITING_DSL_SAVE_SEQUENCE, marker.sequence());
        return mongoUpsertHelper.updateAndAppend(update, notBehindASaveOfTheSession, EDITING_DSL_SAVES, entry, EDITING_DSL_SAVES_KEPT);
    }

    @Override
    public Mono<Boolean> updateEditState(String applicationId, Boolean editingFinished) {
        return findById(applicationId)
                .flatMap(newApplication -> {
                    Application application = Application.builder().editingUserId("").build();
                    if(editingFinished) return mongoUpsertHelper.updateById(application, applicationId);
                    return Mono.just(true);
                });
    }

    @Override
    public Mono<Application> create(Application newApplication, String visitorId) {
        return repository.save(newApplication)
                .delayUntil(app -> resourcePermissionService.addResourcePermissionToUser(app.getId(), visitorId, ResourceRole.OWNER, ResourceType.APPLICATION));
    }

    /**
     * If you don't need dsl, please use {@link #findByOrganizationIdWithoutDsl(String)}
     */
    @Override
    public Flux<Application> findByOrganizationIdWithDsl(String organizationId) {
        return repository.findByOrganizationIdWithDsl(organizationId);
    }

    @Override
    public Flux<Application> findByOrganizationIdWithoutDsl(String organizationId) {
        return repository.findByOrganizationId(organizationId);
    }

    @Override
    public Flux<Application> findAllMarketplaceApps() {
        return repository.findByPublicToAllIsTrueAndPublicToMarketplaceIsTrue();
    }

    @Override
    public Flux<Application> findAllAgencyProfileApps() {
        return repository.findByPublicToAllIsTrueAndAgencyProfileIsTrue();
    }

    @Override
    public Mono<Long> countByOrganizationId(String orgId, ApplicationStatus applicationStatus) {
        return repository.countByOrganizationIdAndApplicationStatus(orgId, applicationStatus);
    }

    /**
     * The applications of a list of keys, each a slug, an object id or a gid, in any mix. Unlike one key
     * ({@link #findByIdWithoutDsl}, NEW-78), every non-blank key is looked up by slug first, and the keys no slug matched by object id or gid
     * ({@link IdOrGidLookup}); an application named by two keys is answered once. Before, a slug match dropped every other
     * key (BF-154), the kind of the list was taken from its first element (BF-155), and a list starting with a slug that
     * has a hyphen was taken for gids and never looked up by slug (BF-156).
     * <p>
     * A blank key (null, empty or only whitespace, as {@code StringUtils.isBlank} decides) names no application and is
     * dropped before any query (NEW-104: a null key matched every application without a slug, a blank one the application
     * stored with that slug). Limits: a null list fails as before; the slug query has no state filter, as before; a key of
     * invisible characters {@code StringUtils.isBlank} does not count as whitespace is not blank.
     */
    @Override
    public Flux<Application> findByIdIn(List<String> applicationIds) {
        List<String> keys = applicationIds.stream().filter(StringUtils::isNotBlank).toList();
        if (keys.isEmpty()) {
            return Flux.empty();
        }
        return repository.findBySlugIn(keys).collectList()
                .flatMapMany(bySlug -> Flux.concat(Flux.fromIterable(bySlug), IdOrGidLookup.find(keysWithoutSlugMatch(keys, bySlug),
                        repository::findByIdIn, repository::findByGidIn)))
                .distinct(HasIdAndAuditing::getId);
    }

    /** The keys that are not the slug of one of {@code bySlug}, the applications a slug lookup of the keys found. */
    private static List<String> keysWithoutSlugMatch(Collection<String> keys, List<Application> bySlug) {
        Set<String> slugs = bySlug.stream().map(Application::getSlug).collect(Collectors.toSet());
        return keys.stream().filter(key -> !slugs.contains(key)).toList();
    }

    @Override
    public Mono<List<Application>> getAllDependentModulesFromApplicationId(String applicationId, boolean viewMode) {
        return findById(applicationId)
                .flatMap(app -> getAllDependentModulesFromApplication(app, viewMode));
    }

    @Override
    public Mono<List<Application>> getAllDependentModulesFromApplication(Application application, boolean viewMode) {
        return application.getLiveApplicationDsl(applicationRecordService).switchIfEmpty(Mono.just(new HashMap<>())).flatMap(liveApplicationDsl -> {
            Map<String, Object> dsl = viewMode ? liveApplicationDsl : application.getEditingApplicationDSL();
            return getAllDependentModulesFromDsl(dsl);
        });
    }

    @Override
    public Mono<List<Application>> getAllDependentModulesFromDsl(Map<String, Object> dsl) {
        Set<String> circularDependencyCheckSet = Sets.newHashSet();
        return Mono.just(getDependentModulesFromDsl(dsl))
                .doOnNext(circularDependencyCheckSet::addAll)
                .flatMapMany(moduleSet -> findByIdIn(Lists.newArrayList(moduleSet)))
                .onErrorContinue((e, i) -> log.warn("get dependent modules on error continue , {}", e.getMessage()))
                .expandDeep(module -> getDependentModules(module, circularDependencyCheckSet))
                .collectList();
    }

    private Flux<Application> getDependentModules(Application module, Set<String> circularDependencyCheckSet) {
        return module.getLiveModules(applicationRecordService).flatMapMany(modules -> Flux.fromIterable(modules)
                .filter(moduleId -> !circularDependencyCheckSet.contains(moduleId))
                .doOnNext(circularDependencyCheckSet::add)
                .collectList()
                .flatMapMany(this::findByIdIn)
                .onErrorContinue((e, i) -> log.warn("get dependent modules on error continue , {}", e.getMessage())));
    }

    @Override
    public Mono<Boolean> setApplicationPublicToAll(String applicationId, boolean publicToAll) {
        Application application = Application.builder()
                .publicToAll(publicToAll)
                .build();
        return mongoUpsertHelper.updateById(application, applicationId);
    }

    // Falk: String title, String category, String description, String image will be set in Application Settings inside DSL by Frontend
    @Override
    public Mono<Boolean> setApplicationPublicToMarketplace(String applicationId, Boolean publicToMarketplace) {

        // findById only proves the application exists; the write carries the flag alone, like the other flags, so a
        // save of the editing DSL that commits in between is not undone
        return findById(applicationId)
                .flatMap(application -> mongoUpsertHelper.updateById(
                        Application.builder().publicToMarketplace(publicToMarketplace).build(), applicationId));
    }

    @Override
    public Mono<Boolean> setApplicationAsAgencyProfile(String applicationId, boolean agencyProfile) {
        Application application = Application.builder()
                .agencyProfile(agencyProfile)
                .build();
        return mongoUpsertHelper.updateById(application, applicationId);
    }


    @Override
    @NonEmptyMono
    @SuppressWarnings("ReactiveStreamsNullableInLambdaInTransform")
    public Mono<Set<String>> getFilteredPublicApplicationIds(ApplicationRequestType requestType, Collection<String> applicationIds, String userId, Boolean isPrivateMarketplace) {
        boolean isAnonymous = StringUtils.isBlank(userId);
    	switch(requestType)
    	{
	    	case PUBLIC_TO_ALL:
	    		if (isAnonymous)
	    		{
	    			return getPublicApplicationIds(applicationIds);
	    		}
	    		else
	    		{
	    			return getPrivateApplicationIds(applicationIds, userId);
	    		}
	    	case PUBLIC_TO_MARKETPLACE:
	    		return getPublicMarketplaceApplicationIds(applicationIds, isAnonymous, isPrivateMarketplace);
	    	case AGENCY_PROFILE:
	    		return getPublicAgencyApplicationIds(applicationIds);
	    	default:
	    		return Mono.empty();
    	}
    }
    
    
    /**
     * Find all public applications - doesn't matter if user is anonymous, because these apps are public 
     */
    @Override
    @NonEmptyMono
    @SuppressWarnings("ReactiveStreamsNullableInLambdaInTransform")
    public Mono<Set<String>> getPublicApplicationIds(Collection<String> applicationIds) {
        return IdOrGidLookup.matchingKeys(applicationIds,
                repository::findByPublicToAllIsTrueAndIdIn, HasIdAndAuditing::getId,
                repository::findByPublicToAllIsTrueAndGidIn, Application::getGid);
    }


    /**
     * Find all private applications for viewing.
     * <p>
     * Each key is looked up by slug first and, when no slug matched it, by object id or gid ({@link IdOrGidLookup}), in any
     * mix (BF-154, BF-155: a slug match dropped every other key, and the kind of the set was taken from its first element).
     * A key found by object id or gid is answered as given; a key found by slug is answered as the application's object id,
     * as before.
     * <p>
     * A blank key (null, empty or only whitespace, as {@code StringUtils.isBlank} decides) names no application and is
     * dropped before any query (NEW-109: a null key answered every application of the creator without a slug, a blank key
     * the creator's application stored with that slug). Limits: a null collection fails as before; a key found by slug is
     * answered as the application's object id, so the answer can hold ids that were not keys, as before; a key of invisible
     * characters {@code StringUtils.isBlank} does not count as whitespace is not blank.
     */
    @Override
    @NonEmptyMono
    @SuppressWarnings("ReactiveStreamsNullableInLambdaInTransform")
    public Mono<Set<String>> getPrivateApplicationIds(Collection<String> applicationIds, String userId) {

    	// TODO: in 2.4.0 we need to check whether the app was published or not
        List<String> nonBlankKeys = applicationIds.stream().filter(StringUtils::isNotBlank).toList();
        if (nonBlankKeys.isEmpty()) {
            return Mono.just(new HashSet<>());
        }
        return repository.findByCreatedByAndSlugIn(userId, nonBlankKeys).collectList()
                .flatMap(bySlug -> IdOrGidLookup.matchingKeys(keysWithoutSlugMatch(nonBlankKeys, bySlug),
                                ids -> repository.findByCreatedByAndIdIn(userId, ids), HasIdAndAuditing::getId,
                                gids -> repository.findByCreatedByAndGidIn(userId, gids), Application::getGid)
                        .map(keys -> {
                            Set<String> answered = new HashSet<>(keys);
                            bySlug.forEach(application -> answered.add(application.getId()));
                            return answered;
                        }));
    }
    
    
    /**
     * Find all marketplace applications - filter based on whether user is anonymous and whether it's a private marketplace
     */
    @Override
    @NonEmptyMono
    @SuppressWarnings("ReactiveStreamsNullableInLambdaInTransform")
    public Mono<Set<String>> getPublicMarketplaceApplicationIds(Collection<String> applicationIds, boolean isAnonymous, boolean isPrivateMarketplace) {

    	if ((isAnonymous && !isPrivateMarketplace) || !isAnonymous)
    	{
            return IdOrGidLookup.matchingKeys(applicationIds,
                    repository::findByPublicToAllIsTrueAndPublicToMarketplaceIsTrueAndIdIn, HasIdAndAuditing::getId,
                    repository::findByPublicToAllIsTrueAndPublicToMarketplaceIsTrueAndGidIn, Application::getGid);
    	}
    	return Mono.empty();
    }

    /**
     * Find all agency applications
     */
    @Override
    @NonEmptyMono
    @SuppressWarnings("ReactiveStreamsNullableInLambdaInTransform")
    public Mono<Set<String>> getPublicAgencyApplicationIds(Collection<String> applicationIds) {

        return IdOrGidLookup.matchingKeys(applicationIds,
                repository::findByPublicToAllIsTrueAndAgencyProfileIsTrueAndIdIn, HasIdAndAuditing::getId,
                repository::findByPublicToAllIsTrueAndAgencyProfileIsTrueAndGidIn, Application::getGid);
    }

    @Override
    public Flux<Application> findAll() {
        return repository.findAll();
    }

    /**
     * Writes only {@code lastEditedAt} and {@code editingUserId} (and the audit fields the helper sets), never the DSL, so
     * an editor save that commits at the same moment is not overwritten. Answers whether the write changed an application: the
     * helper stamps the update time with the current instant, so a found application is changed on every call; a write that
     * lands in the same millisecond as the previous one with the same values would answer {@code false} for a found one.
     */
    @Override
    public Mono<Boolean> updateLastEditedAt(String applicationId, Instant time, String visitorId) {
        Application partial = Application.builder().lastEditedAt(time).editingUserId(visitorId).build();
        return mongoUpsertHelper.updateById(partial, applicationId);
    }

    @Override
    public Mono<Map<String, Object>> getLiveDSLByApplicationId(String applicationId) {
        return applicationRecordService.getLatestRecordByApplicationId(applicationId)
                .map(ApplicationVersion::getApplicationDSL)
                .switchIfEmpty(findById(applicationId)
                        .map(Application::getEditingApplicationDSL));
    }

    /**
     * Writes only the slug (and the audit fields the helper sets): the read goes through {@code repository.findById}, which
     * projects a field list, so replacing the document with that object would drop the rest of it. A write that changed nothing
     * answers {@code false} although a document matched, so then the application is read again only to prove it exists, and
     * the object already held, with the new slug set, is answered (the re-read one carries no slug: the projection leaves it out).
     */
    @Override
    public Mono<Application> updateSlug(String applicationId, String newSlug) {
        return repository.findById(applicationId).flatMap(application -> repository.existsByOrganizationIdAndSlug(application.getOrganizationId(), newSlug).flatMap(exists -> {
            if (!SlugUtils.validate(newSlug)) {
                return Mono.error(new BizException(BizError.SLUG_INVALID, "SLUG_INVALID"));
            }
            if (exists) {
                return Mono.error(new BizException(BizError.SLUG_DUPLICATE_ENTRY, "SLUG_DUPLICATE_ENTRY"));
            }
            application.setSlug(newSlug);
            return mongoUpsertHelper.updateById(Application.builder().slug(newSlug).build(), applicationId)
                    .flatMap(written -> written
                            ? Mono.just(application)
                            : repository.findById(applicationId).map(found -> application));
        }));
    }
}
