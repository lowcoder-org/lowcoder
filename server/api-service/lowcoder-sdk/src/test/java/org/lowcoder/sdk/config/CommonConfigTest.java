package org.lowcoder.sdk.config;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.constants.WorkspaceMode;

/**
 * {@link CommonConfig}: the human-readable size normalisation behind the three {@code max*Size} settings, the combination
 * of the two CORS settings, and the small derived values.
 */
public class CommonConfigTest {

    @Test
    public void sizesWithAUnitAreNormalisedToNumberLetterAndBAndOtherTextIsKept() {
        Map<String, String> expected = new LinkedHashMap<>();
        expected.put("10m", "10MB");
        expected.put("10M", "10MB");
        expected.put("10 MB", "10MB");
        expected.put("  1.5 g  ", "1.5GB");
        expected.put("2k", "2KB");
        expected.put("3T", "3TB");
        expected.put("5MB", "5MB");
        expected.put("5mb", "5MB");
        expected.put("512", "512");
        expected.put("7 b", "7");
        expected.put("abc", "abc");
        expected.put("10 xb", "10 xb");
        expected.put("-5m", "-5m");
        expected.put("1.m", "1.m");
        expected.put("", "");
        expected.forEach((input, normalized) -> {
            System.out.println("[CommonConfigTest] '" + input + "' -> '" + CommonConfig.normalizeDataUnits(input) + "'");
            assertEquals(normalized, CommonConfig.normalizeDataUnits(input), "'" + input + "'");
        });
    }

    /** {@code sizeBytes} reads a size as a long; {@code bufferLimitBytes} still cuts at what a buffer can hold. */
    @Test
    public void sizeBytesReadsALongAndRefusesWhatIsNoSizeNamingTheSetting() {
        long threeGiB = CommonConfig.sizeBytes("X", "3g");
        System.out.println("[CommonConfigTest] sizeBytes('X', '3g') = " + threeGiB);
        assertEquals(3_221_225_472L, threeGiB);

        for (String size : new String[] {"9999999999g", "", "  ", null, "lots", "0"}) {
            IllegalArgumentException error = assertThrows(IllegalArgumentException.class, () -> CommonConfig.sizeBytes("X", size));
            System.out.println("[CommonConfigTest] sizeBytes('X', " + (size == null ? "null" : "'" + size + "'") + ") -> " + error.getMessage());
            assertTrue(error.getMessage().contains("X"), error.getMessage());
        }

        int cut = CommonConfig.bufferLimitBytes("X", "9999999999g");
        System.out.println("[CommonConfigTest] bufferLimitBytes('X', '9999999999g') = " + cut);
        assertEquals(Integer.MAX_VALUE, cut);
    }

    @Test
    public void theTwoSizeSettersNormaliseAndTheDefaultsAreTwentyMegabytes() {
        CommonConfig config = new CommonConfig();
        assertEquals("20MB", config.getMaxQueryRequestSize());
        assertEquals("20MB", config.getMaxQueryResponseSize());
        assertEquals(300, config.getMaxQueryTimeout());

        config.setMaxQueryRequestSize("1 g");
        config.setMaxQueryResponseSize("100k");

        assertEquals("1GB", config.getMaxQueryRequestSize());
        assertEquals("100KB", config.getMaxQueryResponseSize());
    }

    @Test
    public void corsDomainsFromTheListAndTheCommaStringAreCombinedListFirst() {
        CommonConfig.Security security = new CommonConfig.Security();
        assertEquals(List.of(), security.getAllCorsAllowedDomains(), "nothing configured");

        security.setCorsAllowedDomainString("a.com,b.com");
        assertEquals(List.of("a.com", "b.com"), security.getAllCorsAllowedDomains());

        security.setCorsAllowedDomains(List.of("x.com"));
        assertEquals(List.of("x.com", "a.com", "b.com"), security.getAllCorsAllowedDomains());

        security.setCorsAllowedDomainString("  ");
        assertEquals(List.of("x.com"), security.getAllCorsAllowedDomains(), "a blank string adds nothing");

        security.setCorsAllowedDomains(List.of());
        security.setCorsAllowedDomainString("*");
        assertEquals(List.of("*"), security.getAllCorsAllowedDomains(), "the default of the application yaml");
    }

    /** D-54: only the trailing run of slashes is removed; a doubled slash elsewhere, an empty string and null are kept as they are. */
    @Test
    public void withoutTrailingSlashesRemovesOnlyTheTrailingRun() {
        Map<String, String> expected = new LinkedHashMap<>();
        expected.put("http://h", "http://h");
        expected.put("http://h/", "http://h");
        expected.put("http://h//", "http://h");
        expected.put("http://h///", "http://h");
        expected.put("http://h/base//", "http://h/base");
        expected.put("http://h//base/", "http://h//base");
        expected.put("", "");
        expected.forEach((input, normalized) -> {
            System.out.println("[CommonConfigTest] withoutTrailingSlashes('" + input + "') -> '" + CommonConfig.withoutTrailingSlashes(input) + "'");
            assertEquals(normalized, CommonConfig.withoutTrailingSlashes(input), "'" + input + "'");
        });

        assertEquals(null, CommonConfig.withoutTrailingSlashes(null), "null stays null");
    }

    @Test
    public void derivedValuesFollowTheirSettings() {
        CommonConfig config = new CommonConfig();
        assertTrue(config.isSelfHost());
        assertFalse(config.isEnterpriseMode(), "the default workspace mode is saas");
        config.setCloud(true);
        config.getWorkspace().setMode(WorkspaceMode.ENTERPRISE);
        assertFalse(config.isSelfHost());
        assertTrue(config.isEnterpriseMode());

        assertEquals(24L * 3600, config.getCookie().getMaxAgeInSeconds(), "one day by default");
        config.getCookie().setMaxAgeInHours(2);
        assertEquals(7200L, config.getCookie().getMaxAgeInSeconds());

        assertEquals(List.of(), config.getSecurity().getForbiddenEndpoints(), "unset gives an empty list, not null");
        CommonConfig.ApiEndpoint endpoint = new CommonConfig.ApiEndpoint();
        endpoint.setUri("/x");
        config.getSecurity().setForbiddenEndpoints(List.of(endpoint));
        assertEquals(List.of(endpoint), config.getSecurity().getForbiddenEndpoints());
    }

    private static final String SETTING = "LOWCODER_TEST_SIZE";
    private static final int MEBIBYTE = 1024 * 1024;

    @Test
    public void bufferLimitBytesReadsEverySizeTheOtherServicesAccept() {
        Map<String, Integer> expected = new LinkedHashMap<>();
        expected.put("1048576", MEBIBYTE);
        expected.put("10b", 10);
        expected.put("2k", 2048);
        expected.put("20m", 20 * MEBIBYTE);
        expected.put("20mb", 20 * MEBIBYTE);
        expected.put("20MB", 20 * MEBIBYTE);
        expected.put(" 30 MB ", 30 * MEBIBYTE);
        expected.put("1.5m", MEBIBYTE + MEBIBYTE / 2);
        expected.put("1.5g", 1610612736);
        expected.put("3g", Integer.MAX_VALUE);
        expected.put("1p", Integer.MAX_VALUE);
        // a blank setting starts the server today, and keeps meaning the default
        expected.put("", 20 * MEBIBYTE);
        expected.put("  ", 20 * MEBIBYTE);
        expected.forEach((size, bytes) -> assertEquals(bytes.intValue(), CommonConfig.bufferLimitBytes(SETTING, size), "'" + size + "'"));
    }

    @Test
    public void bufferLimitBytesRefusesWhatIsNoPositiveSizeAndNamesTheSetting() {
        for (String size : new String[] {"abc", "0", "0m", "-5m", "10x", "1.m", "10bb", "10 b b", "20mbb"}) {
            IllegalArgumentException thrown = assertThrows(IllegalArgumentException.class,
                    () -> CommonConfig.bufferLimitBytes(SETTING, size), "'" + size + "'");
            assertTrue(thrown.getMessage().contains(SETTING), thrown.getMessage());
        }
        assertThrows(IllegalArgumentException.class, () -> new CommonConfig().setMaxQueryRequestSize("abc"));
        assertThrows(IllegalArgumentException.class, () -> new CommonConfig().setMaxQueryResponseSize("abc"));
    }
}
