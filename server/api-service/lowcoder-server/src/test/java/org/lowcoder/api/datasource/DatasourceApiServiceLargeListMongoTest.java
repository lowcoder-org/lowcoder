package org.lowcoder.api.datasource;

import static org.assertj.core.api.Assertions.assertThat;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.api.common.InitData;
import org.lowcoder.api.common.mockuser.WithMockUser;
import org.lowcoder.domain.datasource.model.Datasource;
import org.lowcoder.domain.datasource.model.DatasourceCreationSource;
import org.lowcoder.domain.datasource.model.DatasourceStatus;
import org.lowcoder.domain.datasource.repository.DatasourceRepository;
import org.lowcoder.domain.permission.model.ResourceRole;
import org.lowcoder.domain.permission.service.ResourcePermissionService;
import org.lowcoder.domain.plugin.client.DatasourcePluginClient;
import org.lowcoder.domain.plugin.client.dto.DatasourcePluginDefinition;
import org.lowcoder.domain.plugin.service.DatasourceMetaInfoService;
import org.lowcoder.sdk.models.JsDatasourceConnectionConfig;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/**
 * The datasource list of an organization with 449 or more datasources, against a real MongoDB (Testcontainers) and the
 * real beans: the unit test of the same listing uses mocks and generated lists, so it does not show that the stored
 * datasources, read by the Mongo driver, come back as a list that completes. 449 is the smallest size that stalled the
 * listing; 448 completed.
 */
@SpringBootTest
@ActiveProfiles("test")
class DatasourceApiServiceLargeListMongoTest {

    private static final String LOG_PREFIX = "[DatasourceApiServiceLargeListMongoTest] ";
    private static final String ORG_ID = "org01";
    private static final String CREATOR_ID = "user01";
    private static final int FIRST_STALLING_LIST_SIZE = 449;
    private static final String NAME_PREFIX = "large-list-";
    private static final String JS_TYPE = "someJsPlugin";
    private static final Duration CREATE_WAIT = Duration.ofSeconds(120);
    private static final Duration LIST_WAIT = Duration.ofSeconds(20);

    /** Every type is a JS datasource whose config is the stored map, and its plugin declares no params. */
    @MockitoBean
    private DatasourceMetaInfoService datasourceMetaInfoService;
    @MockitoBean
    private DatasourcePluginClient datasourcePluginClient;
    @Autowired
    private DatasourceApiService datasourceApiService;
    @Autowired
    private DatasourceRepository datasourceRepository;
    @Autowired
    private ResourcePermissionService resourcePermissionService;
    @Autowired
    private InitData initData;

    @BeforeEach
    void beforeEach() {
        initData.init();
        when(datasourceMetaInfoService.isJsDatasourcePlugin(anyString())).thenReturn(true);
        DatasourcePluginDefinition definition = new DatasourcePluginDefinition();
        definition.put("dataSourceConfig", Map.of("params", List.of()));
        when(datasourcePluginClient.getDatasourcePluginDefinition(anyString())).thenReturn(Mono.just(definition));
    }

    /** A stored datasource of the organization whose creator holds the OWNER role on it, as a created one does. */
    private Mono<Datasource> store(String name) {
        JsDatasourceConnectionConfig config = new JsDatasourceConnectionConfig();
        config.put("host", "db.example");
        Datasource datasource = Datasource.builder().organizationId(ORG_ID).name(name).type(JS_TYPE)
                .gid(UUID.randomUUID().toString()).creationSource(DatasourceCreationSource.USER_CREATED.getValue())
                .datasourceStatus(DatasourceStatus.NORMAL).detailConfig(config).createdBy(CREATOR_ID).build();
        return datasourceRepository.save(datasource)
                .delayUntil(saved -> resourcePermissionService.addDataSourcePermissionToUser(saved.getId(), CREATOR_ID, ResourceRole.OWNER));
    }

    /** Catches a listing that never answers for 449 stored datasources of one organization: all of them come back. */
    @Test
    @WithMockUser(id = CREATOR_ID)
    void listOrgDataSources_answersAllOf449StoredDatasources() {
        String namePrefix = NAME_PREFIX + System.nanoTime() + "-";
        Flux.range(0, FIRST_STALLING_LIST_SIZE)
                .concatMap(i -> store(namePrefix + i))
                .then()
                .block(CREATE_WAIT);

        long startedAt = System.nanoTime();
        List<DatasourceView> views = datasourceApiService.listOrgDataSources(ORG_ID, namePrefix, null)
                .collectList()
                .block(LIST_WAIT);

        System.out.println(LOG_PREFIX + FIRST_STALLING_LIST_SIZE + " stored datasources: "
                + (views == null ? "no answer" : views.size() + " listed") + " in " + (System.nanoTime() - startedAt) / 1_000_000 + " ms");
        assertThat(views).isNotNull();
        assertThat(views).hasSize(FIRST_STALLING_LIST_SIZE);
        assertThat(views).allSatisfy(view -> assertThat(view.edit()).as("the creator may edit it").isTrue());
    }
}
