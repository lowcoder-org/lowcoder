package org.lowcoder.api.util;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.lowcoder.api.contract.support.JsonBoundaryClassification;

/**
 * A cached {@code Flux} that is read by an operator which waits, per item, on a value derived from the same cache stops
 * answering once the cache holds 449 items: a list of that size never completes. The form that completes reads the
 * cache whole first ({@code cache().collectList().flatMapIterable(...)}, {@code FluxHelper.cacheCompletely}).
 *
 * <p>The guard scans the main sources of every module under the api-service root. Per brace block it looks for a local
 * assigned from an expression that ends in {@code .cache(...)} and is declared {@code Flux<...>} or {@code var}; its scope
 * runs to the next assignment of that name among the direct statements of the block, and covers the nested blocks up to
 * there. An assignment inside a nested block (a conditional one) does not end the scope, so a later use is still read as
 * the cached value; two rows of the sample table pin both sides of this rule. A later local whose initializer names
 * the cached local, or an already derived one, is derived. A finding is a statement whose expression starts with the
 * cached local and whose chain, before the first collecting operator, calls {@code filterWhen}, {@code flatMap},
 * {@code concatMap}, {@code flatMapSequential} or {@code delayUntil} with an argument that names a derived value.
 * Comments and the contents of string literals are blanked first.
 *
 * <p>Limits: a heuristic over source text. It does not see a cache that is passed in or returned, one that is used
 * inline without a local, a derived value reached through a field or another method, other operators that replay, or
 * code in another language.
 */
class CachedFluxReuseGuardTest {

    private static final String LOG_PREFIX = "[CachedFluxReuseGuardTest] ";
    private static final String MAIN_JAVA = "src/main/java";
    private static final String JAVA_SUFFIX = ".java";
    private static final Set<String> SKIPPED_DIRECTORIES = Set.of("target", "node_modules", ".git");
    private static final List<String> ASYNC_OPERATORS = List.of("filterWhen", "flatMap", "concatMap", "flatMapSequential", "delayUntil");
    private static final Set<String> COLLECTING_OPERATORS = Set.of("collectList", "collectMap", "collectMultimap",
            "collectSortedList", "collect", "count", "next", "last", "hasElements", "then", "thenReturn", "reduce",
            "elementAt", "single", "any", "all", "blockFirst", "blockLast", "sort");
    private static final Pattern ASSIGNMENT = Pattern.compile(
            "^(?:final\\s+)?(?:(Flux<[\\s\\S]*?>|[\\w.]+(?:<[\\s\\S]*?>)?)\\s+)?(\\w+)\\s*=(?!=)\\s*([\\s\\S]*)$");
    private static final Pattern CACHE_CALL_START = Pattern.compile("\\.\\s*cache\\s*\\(");
    private static final Pattern ONLY_TRAILING_WHITESPACE = Pattern.compile("\\s*$");
    /** How deep parentheses may nest inside the arguments of the {@code .cache(...)} call that ends an expression. */
    private static final int MAX_CACHE_ARGUMENT_NESTING = 2;
    private static final Pattern FLUX_DECLARATION = Pattern.compile("\\bFlux<[^=;]*?>\\s+(\\w+)\\s*[=;]");
    private static final Pattern CHAIN_CALL = Pattern.compile("^\\s*\\.\\s*(?:<[^>]*>)?(\\w+)\\s*\\(");
    private static final Pattern RETURN_PREFIX = Pattern.compile("^return\\s+");

    private record Finding(String file, int line, String local, String operator) {
        @Override
        public String toString() {
            return file + ":" + line + " '" + local + "' (a cached Flux) ." + operator + "(...) waits on a value derived from it";
        }
    }

    // ---------------------------------------------------------------------------------------------- the scanner

    /** Comments and string/char literal contents blanked, offsets and line numbers kept. */
    static String blankCommentsAndLiterals(String text) {
        char[] out = text.toCharArray();
        int n = text.length();
        int i = 0;
        while (i < n) {
            if (text.startsWith("//", i)) {
                int end = text.indexOf('\n', i);
                end = end < 0 ? n : end;
                Arrays.fill(out, i, end, ' ');
                i = end;
            } else if (text.startsWith("/*", i)) {
                int end = text.indexOf("*/", i + 2);
                end = end < 0 ? n : end + 2;
                blankKeepingNewlines(out, i, end);
                i = end;
            } else if (text.startsWith("\"\"\"", i)) {
                int end = i + 3;
                while (end < n && !text.startsWith("\"\"\"", end)) {
                    end += text.charAt(end) == '\\' ? 2 : 1;
                }
                blankKeepingNewlines(out, i + 3, Math.min(end, n));
                i = end + 3;
            } else if (text.charAt(i) == '"' || text.charAt(i) == '\'') {
                char quote = text.charAt(i);
                int end = i + 1;
                while (end < n && text.charAt(end) != quote) {
                    end += text.charAt(end) == '\\' ? 2 : 1;
                }
                blankKeepingNewlines(out, i + 1, Math.min(end, n));
                i = end + 1;
            } else {
                i++;
            }
        }
        return new String(out);
    }

    /** Blanks {@code out[from, to)} but keeps its line breaks, so the line numbers of what follows stay right. */
    private static void blankKeepingNewlines(char[] out, int from, int to) {
        for (int k = from; k < to; k++) {
            if (out[k] != '\n') {
                out[k] = ' ';
            }
        }
    }

    /** Start and end offsets of every brace pair, sorted by start. */
    private static List<int[]> blocks(String text) {
        List<Integer> open = new ArrayList<>();
        List<int[]> result = new ArrayList<>();
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '{') {
                open.add(i);
            } else if (c == '}' && !open.isEmpty()) {
                result.add(new int[]{open.remove(open.size() - 1), i});
            }
        }
        result.sort(Comparator.comparingInt(block -> block[0]));
        return result;
    }

    private record Statement(int offset, String text) {
    }

    /** The direct statements of the block {@code text[start + 1, end)}. */
    private static List<Statement> statements(String text, int start, int end) {
        List<Statement> result = new ArrayList<>();
        int paren = 0;
        int brace = 0;
        int statementStart = start + 1;
        for (int i = start + 1; i < end; i++) {
            char c = text.charAt(i);
            if (c == '(') {
                paren++;
            } else if (c == ')') {
                paren--;
            } else if (c == '{') {
                brace++;
            } else if (c == '}') {
                brace--;
                if (brace == 0 && paren == 0) {
                    statementStart = i + 1;
                }
            } else if (c == ';' && paren == 0 && brace == 0) {
                String raw = text.substring(statementStart, i);
                String stripped = raw.strip();
                if (!stripped.isEmpty()) {
                    int leading = raw.length() - raw.stripLeading().length();
                    result.add(new Statement(statementStart + leading, stripped));
                }
                statementStart = i + 1;
            }
        }
        return result;
    }

    private record Call(String name, String argument) {
    }

    /** The method calls of a chain such as {@code .map(...).filterWhen(...)}, in order. */
    private static List<Call> chainCalls(String chain) {
        List<Call> calls = new ArrayList<>();
        int i = 0;
        int n = chain.length();
        while (i < n) {
            Matcher matcher = CHAIN_CALL.matcher(chain.substring(i));
            if (!matcher.find()) {
                break;
            }
            int argumentStart = i + matcher.end();
            int depth = 1;
            int k = argumentStart;
            while (k < n && depth > 0) {
                char c = chain.charAt(k);
                depth += c == '(' ? 1 : c == ')' ? -1 : 0;
                k++;
            }
            calls.add(new Call(matcher.group(1), chain.substring(argumentStart, k - 1)));
            i = k;
        }
        return calls;
    }

    /** True when the expression ends in a {@code .cache(...)} call whose arguments nest parentheses at most {@link #MAX_CACHE_ARGUMENT_NESTING} deep. */
    private static boolean endsWithCache(String expression) {
        Matcher start = CACHE_CALL_START.matcher(expression);
        while (start.find()) {
            int depth = 0;
            for (int i = start.end(); i < expression.length() && depth <= MAX_CACHE_ARGUMENT_NESTING; i++) {
                char c = expression.charAt(i);
                if (c == '(') {
                    depth++;
                } else if (c == ')' && depth > 0) {
                    depth--;
                } else if (c == ')') {
                    if (ONLY_TRAILING_WHITESPACE.matcher(expression).region(i + 1, expression.length()).lookingAt()) {
                        return true;
                    }
                    break;
                }
            }
        }
        return false;
    }

    private static boolean namesAny(String expression, Set<String> names) {
        return names.stream().anyMatch(name -> Pattern.compile("\\b" + Pattern.quote(name) + "\\b").matcher(expression).find());
    }

    /** The findings of one source text; {@code file} only labels them. */
    static List<String> scan(String file, String source) {
        String text = blankCommentsAndLiterals(source);
        Set<String> fluxNames = new HashSet<>();
        Matcher declarations = FLUX_DECLARATION.matcher(text);
        while (declarations.find()) {
            fluxNames.add(declarations.group(1));
        }
        List<int[]> allBlocks = blocks(text);
        List<List<Statement>> perBlock = allBlocks.stream().map(block -> statements(text, block[0], block[1])).toList();
        Set<Finding> findings = new TreeSet<>(Comparator.comparingInt(Finding::line).thenComparing(Finding::local).thenComparing(Finding::operator));
        for (int b = 0; b < allBlocks.size(); b++) {
            int blockStart = allBlocks.get(b)[0];
            int blockEnd = allBlocks.get(b)[1];
            List<Statement> own = perBlock.get(b);
            for (Statement statement : own) {
                Matcher assignment = ASSIGNMENT.matcher(statement.text());
                if (!assignment.matches() || !endsWithCache(assignment.group(3))) {
                    continue;
                }
                String declared = assignment.group(1);
                String name = assignment.group(2);
                boolean isFlux = declared != null && (declared.startsWith("Flux<") || declared.equals("var"))
                        || declared == null && fluxNames.contains(name);
                if (!isFlux) {
                    continue;
                }
                int scopeEnd = blockEnd;
                for (Statement later : own) {
                    Matcher laterAssignment = ASSIGNMENT.matcher(later.text());
                    if (later.offset() > statement.offset() && laterAssignment.matches() && laterAssignment.group(2).equals(name)) {
                        scopeEnd = later.offset() + later.text().length();
                        break;
                    }
                }
                final int scopeLimit = scopeEnd;
                List<Statement> laterStatements = new ArrayList<>();
                for (int b2 = 0; b2 < allBlocks.size(); b2++) {
                    int[] inner = allBlocks.get(b2);
                    if (blockStart <= inner[0] && inner[1] <= blockEnd) {
                        perBlock.get(b2).stream()
                                .filter(s -> statement.offset() < s.offset() && s.offset() < scopeLimit)
                                .forEach(laterStatements::add);
                    }
                }
                laterStatements.sort(Comparator.comparingInt(Statement::offset));
                Set<String> derived = new LinkedHashSet<>();
                for (Statement later : laterStatements) {
                    Matcher laterAssignment = ASSIGNMENT.matcher(later.text());
                    boolean assigns = laterAssignment.matches();
                    String target = assigns ? laterAssignment.group(2) : null;
                    String expression = assigns ? laterAssignment.group(3) : RETURN_PREFIX.matcher(later.text()).replaceFirst("");
                    if (Pattern.compile("^" + Pattern.quote(name) + "\\s*\\.").matcher(expression).find()) {
                        for (Call call : chainCalls(expression.substring(name.length()))) {
                            if (COLLECTING_OPERATORS.contains(call.name())) {
                                break;
                            }
                            if (ASYNC_OPERATORS.contains(call.name()) && namesAny(call.argument(), derived)) {
                                int line = (int) text.substring(0, later.offset()).chars().filter(c -> c == '\n').count() + 1;
                                findings.add(new Finding(file, line, name, call.name()));
                                break;
                            }
                        }
                    }
                    Set<String> sources = new HashSet<>(derived);
                    sources.add(name);
                    if (target != null && !target.equals(name) && namesAny(expression, sources)) {
                        derived.add(target);
                    }
                }
            }
        }
        return findings.stream().map(Finding::toString).toList();
    }

    // ---------------------------------------------------------------------------------------------- samples

    private static final String SAMPLE_HEAD = """
            class Sample {
                Flux<Item> list(Flux<Item> source) {
            """;
    private static final String SAMPLE_TAIL = """
                }
            }
            """;

    private static String sample(String body) {
        return SAMPLE_HEAD + body + SAMPLE_TAIL;
    }

    static Stream<Arguments> samples() {
        return Stream.of(
                Arguments.of("filterWhen on a Mono collected from the cache", true, sample("""
                        Flux<Item> items = source.cache();
                        Mono<List<String>> ids = items.map(Item::id).collectList().cache();
                        return items.filterWhen(item -> ids.map(list -> list.contains(item.id())));
                        """)),
                Arguments.of("flatMap that zips the item with a Mono collected from the cache", true, sample("""
                        Flux<Item> items = source.cache();
                        Mono<Map<String, User>> users = items.map(Item::createdBy).collectList().flatMap(this::byIds).cache();
                        return items.flatMap(item -> Mono.zip(Mono.just(item), users));
                        """)),
                Arguments.of("a derived value reached through a second local", true, sample("""
                        var items = source.cache();
                        Mono<List<String>> ids = items.map(Item::id).collectList();
                        Mono<Set<String>> idSet = ids.map(HashSet::new).cache();
                        return items.filterWhen(item -> idSet.map(set -> set.contains(item.id())));
                        """)),
                Arguments.of("a cache with a time to live and a nested call as its arguments", true, sample("""
                        Flux<Item> items = source.cache(Duration.ofMinutes(Math.max(1, 2)));
                        Mono<List<String>> ids = items.map(Item::id).collectList().cache();
                        return items.filterWhen(item -> ids.map(list -> list.contains(item.id())));
                        """)),
                Arguments.of("the form that reads the cache whole first", false, sample("""
                        Flux<Item> items = source.cache().collectList().flatMapIterable(Function.identity());
                        Mono<List<String>> ids = items.map(Item::id).collectList().cache();
                        return items.filterWhen(item -> ids.map(list -> list.contains(item.id())));
                        """)),
                Arguments.of("collect first, filter after, as the memberships listing does", false, sample("""
                        Flux<Item> items = source.cache();
                        Mono<Set<String>> active = items.map(Item::id).collectList().map(HashSet::new).cache();
                        return active.flatMapMany(set -> items.filter(item -> set.contains(item.id())));
                        """)),
                Arguments.of("an operator that waits on a value that is not derived from the cache", false, sample("""
                        Flux<Item> items = source.cache();
                        return items.flatMap(item -> service.read(item));
                        """)),
                Arguments.of("the helper", false, sample("""
                        Flux<Item> items = FluxHelper.cacheCompletely(source);
                        Mono<List<String>> ids = items.map(Item::id).collectList().cache();
                        return items.filterWhen(item -> ids.map(list -> list.contains(item.id())));
                        """)),
                Arguments.of("a reassignment of the cached local in the same block ends its scope", false, sample("""
                        Flux<Item> items = source.cache();
                        Mono<List<String>> ids = items.map(Item::id).collectList().cache();
                        items = source;
                        return items.filterWhen(item -> ids.map(list -> list.contains(item.id())));
                        """)),
                Arguments.of("a reassignment inside a nested block does not end the scope (a known limit)", true, sample("""
                        Flux<Item> items = source.cache();
                        Mono<List<String>> ids = items.map(Item::id).collectList().cache();
                        if (source != null) {
                            items = source;
                        }
                        return items.filterWhen(item -> ids.map(list -> list.contains(item.id())));
                        """)),
                Arguments.of("a flagged shape inside a comment", false, sample("""
                        // Flux<Item> items = source.cache();
                        // return items.filterWhen(item -> ids.map(list -> list.contains(item.id())));
                        return source;
                        """)));
    }

    /** Every sample is printed with its verdict; a sample that must be flagged names its cached local and the operator. */
    @ParameterizedTest(name = "{0}")
    @MethodSource("samples")
    void theScannerFlagsOnlyACachedFluxThatAnOperatorWaitsOnPerItem(String title, boolean flagged, String source) {
        List<String> findings = scan("Sample.java", source);

        System.out.println(LOG_PREFIX + title + " -> " + (findings.isEmpty() ? "not flagged" : "flagged: " + findings));
        assertThat(findings.isEmpty()).as(title).isEqualTo(!flagged);
    }

    /** A text block before a flagged statement must not move the line the finding reports. */
    @Test
    void aFindingAfterATextBlockNamesItsOwnLine() {
        String textBlock = "String sql = \"\"\"\n            select 1\n            from t\n            \"\"\";\n";
        String flaggedStatement = "return items.filterWhen(item -> ids.map(list -> list.contains(item.id())));\n";
        String source = sample(textBlock
                + "Flux<Item> items = source.cache();\n"
                + "Mono<List<String>> ids = items.map(Item::id).collectList().cache();\n"
                + flaggedStatement);
        int expectedLine = source.substring(0, source.indexOf(flaggedStatement)).split("\n", -1).length;

        List<String> findings = scan("Sample.java", source);

        System.out.println(LOG_PREFIX + "after a text block: expected line " + expectedLine + ", findings " + findings);
        assertThat(findings).hasSize(1);
        assertThat(findings.get(0)).startsWith("Sample.java:" + expectedLine + " ");
    }

    // ---------------------------------------------------------------------------------------------- the sources

    private static List<Path> mainSources(Path root) {
        try (Stream<Path> walk = Files.walk(root)) {
            return walk
                    .filter(path -> path.toString().endsWith(JAVA_SUFFIX))
                    .filter(path -> path.toString().replace('\\', '/').contains("/" + MAIN_JAVA + "/"))
                    .filter(path -> noSkippedDirectory(root.relativize(path)))
                    .sorted()
                    .toList();
        } catch (IOException e) {
            throw new UncheckedIOException("cannot read the sources under " + root, e);
        }
    }

    /** False for a path with a segment that marks a build output or a dependency folder. */
    private static boolean noSkippedDirectory(Path relative) {
        for (Path segment : relative) {
            if (SKIPPED_DIRECTORIES.contains(segment.toString())) {
                return false;
            }
        }
        return true;
    }

    /**
     * Catches a cached Flux that is read by an operator waiting on a collect of the same cache anywhere in the main
     * sources: a new such site, or the removal of the fix at an existing one.
     */
    @Test
    void theMainSourcesHoldNoCachedFluxThatAnOperatorWaitsOnPerItem() throws IOException {
        Path root = JsonBoundaryClassification.apiServiceRoot();
        List<Path> sources = mainSources(root);
        List<String> findings = new ArrayList<>();
        for (Path source : sources) {
            String relative = root.relativize(source).toString().replace('\\', '/');
            findings.addAll(scan(relative, Files.readString(source, StandardCharsets.UTF_8)));
        }

        System.out.println(LOG_PREFIX + sources.size() + " main sources under " + root + ": " + findings.size() + " finding(s)");
        findings.forEach(finding -> System.out.println(LOG_PREFIX + "FLAG " + finding));
        assertThat(sources).as("main sources found under " + root).isNotEmpty();
        assertThat(findings).as("a cached Flux read by an operator that waits per item on a collect of the same cache").isEmpty();
    }
}
