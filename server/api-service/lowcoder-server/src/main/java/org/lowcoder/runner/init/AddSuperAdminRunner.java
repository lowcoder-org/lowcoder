package org.lowcoder.runner.init;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.lowcoder.runner.migrations.MigrationRunner;
import org.lowcoder.runner.migrations.job.AddSuperAdminUser;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;

/**
 * Runs the super-admin job at every start, after the database change sets ({@link MigrationRunner}) and waiting for its
 * last step. On a new database the account is therefore first written by change set 020, after change set 001 built its
 * indexes, so that no write of the job meets an index build (a second membership row for the same workspace made the
 * build of the unique index fail and the application stop).
 *
 * <p>A failing job is logged ({@link #SETUP_FAILED_LOG}) and the application starts; the job runs again at the next
 * start. Limits: the job has no timeout here, as in change set 020; two instances that start together can overlap on an
 * existing account, and the losing run is logged.
 */
@Slf4j
@RequiredArgsConstructor
@Component
@Order(AddSuperAdminRunner.ORDER)
public class AddSuperAdminRunner implements ApplicationRunner {

    /** Runs right after {@link MigrationRunner}. */
    public static final int ORDER = MigrationRunner.ORDER + 1;

    /** Logged, with the cause, when the job fails: the application starts without it and runs it again at the next start. */
    public static final String SETUP_FAILED_LOG = "Super admin setup failed at this start; the application starts without it and runs it again at the next start";

    private final AddSuperAdminUser addSuperAdminUser;

    @Override
    public void run(ApplicationArguments args) {
        addSuperAdmin();
    }

    public void addSuperAdmin() {
        addSuperAdminUser.addOrUpdateSuperAdmin()
                .onErrorResume(error -> {
                    log.error(SETUP_FAILED_LOG, error);
                    return Mono.empty();
                })
                .block();
    }
}
