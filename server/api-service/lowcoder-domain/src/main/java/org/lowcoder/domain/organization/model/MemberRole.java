package org.lowcoder.domain.organization.model;

import java.util.Arrays;
import java.util.Map;
import java.util.stream.Collectors;

public enum MemberRole {

    MEMBER("member"),
    ADMIN("admin"),
    SUPER_ADMIN("super_admin");

    private static final Map<String, MemberRole> VALUE_MAP;

    static {
        VALUE_MAP = Arrays.stream(values())
                .collect(Collectors.toMap(MemberRole::getValue, it -> it));
    }

    private final String value;

    MemberRole(String value) {
        this.value = value;
    }

    public String getValue() {
        return value;
    }

    public static MemberRole fromValue(String str) {
        return VALUE_MAP.getOrDefault(str, MEMBER);
    }

    public static boolean isAdmin(String str) {
        return ADMIN == fromValue(str);
    }

    /**
     * Whether this role is the same as {@code other} or above it. The order is the declaration order:
     * {@code MEMBER < ADMIN < SUPER_ADMIN}.
     */
    public boolean isAtLeast(MemberRole other) {
        return compareTo(other) >= 0;
    }

}
