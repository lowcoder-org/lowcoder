package org.lowcoder.plugin.es;

import java.util.List;
import java.util.stream.Stream;

import org.slf4j.LoggerFactory;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;

/**
 * Captures what {@link EsConnector} and {@link ReactorRestClientAdaptor} log, for the P12c tests. An event is read as its
 * formatted message plus its rendered throwable (stack trace and causes), because a marker can hide in either.
 */
final class EsLogCapture implements AutoCloseable {

    private final Logger connectorLogger = (Logger) LoggerFactory.getLogger(EsConnector.class);
    private final Logger adaptorLogger = (Logger) LoggerFactory.getLogger(ReactorRestClientAdaptor.class);
    private final ListAppender<ILoggingEvent> connectorEvents = new ListAppender<>();
    private final ListAppender<ILoggingEvent> adaptorEvents = new ListAppender<>();

    EsLogCapture() {
        connectorEvents.start();
        adaptorEvents.start();
        connectorLogger.addAppender(connectorEvents);
        adaptorLogger.addAppender(adaptorEvents);
    }

    List<ILoggingEvent> connectorEvents() {
        return List.copyOf(connectorEvents.list);
    }

    List<ILoggingEvent> adaptorEvents() {
        return List.copyOf(adaptorEvents.list);
    }

    List<ILoggingEvent> allEvents() {
        return Stream.concat(connectorEvents.list.stream(), adaptorEvents.list.stream()).toList();
    }

    static List<ILoggingEvent> errors(List<ILoggingEvent> events) {
        return events.stream().filter(event -> event.getLevel() == Level.ERROR).toList();
    }

    /** The formatted message, then the rendered throwable (empty when the event carries none). */
    static String rendered(ILoggingEvent event) {
        return event.getFormattedMessage() + "\n" + ThrowableProxyUtil.asString(event.getThrowableProxy());
    }

    @Override
    public void close() {
        connectorLogger.detachAppender(connectorEvents);
        adaptorLogger.detachAppender(adaptorEvents);
        connectorEvents.stop();
        adaptorEvents.stop();
    }
}
