package org.lowcoder.plugin.snowflake;

import static org.junit.jupiter.api.Assertions.assertSame;

import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.pf4j.DefaultPluginDescriptor;
import org.pf4j.DefaultPluginManager;
import org.pf4j.PluginWrapper;

/**
 * The PF4J entry point of the plugin: the plugin manager builds it with its wrapper, and it keeps that wrapper.
 *
 * <p>Limits: the wrapper is built by a plugin manager that loads nothing; loading from a JAR is covered by the server's plugin tests.
 */
public class SnowflakePluginTest {

    @Test
    public void thePluginKeepsTheWrapperItWasGiven() {
        PluginWrapper wrapper = new PluginWrapper(new DefaultPluginManager(Path.of("snowflake-plugins-not-loaded")), new DefaultPluginDescriptor(), Path.of("snowflake-plugin"), getClass().getClassLoader());
        SnowflakePlugin plugin = new SnowflakePlugin(wrapper);
        assertSame(wrapper, plugin.getWrapper());
    }
}
