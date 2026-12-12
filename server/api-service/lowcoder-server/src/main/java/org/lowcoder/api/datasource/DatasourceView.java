package org.lowcoder.api.datasource;

import org.lowcoder.domain.datasource.model.Datasource;

/**
 * A datasource of a list answer. {@code edit} is whether the visitor may manage it; when it is false the datasource's config
 * is the one without the values only managers may read ({@code DatasourceConnectionConfig#withoutManagerOnlyValues}), or
 * null where that could not be built.
 */
public record DatasourceView(Datasource datasource, boolean edit, String creatorName) {

    public DatasourceView(Datasource datasource, boolean edit) {
        this(datasource, edit, null);
    }
}
