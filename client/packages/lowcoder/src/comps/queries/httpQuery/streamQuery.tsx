import { simpleMultiComp } from "comps/generators/multi";
import {  ParamsStringControl } from "comps/controls/paramsControl";
import {
  HttpPathPropertyView,
} from "./httpQueryConstants";
import { QueryResult } from "../queryComp";
import { QUERY_EXECUTION_ERROR, QUERY_EXECUTION_OK } from "constants/queryConstants";
import { FunctionControl } from "comps/controls/codeControl";
import { JSONValue } from "util/jsonTypes";
import { withMethodExposing } from "comps/generators/withMethodExposing";
import { stateComp } from "comps/generators";
import { multiChangeAction } from "lowcoder-core";
import { trans } from "i18n";
import { createStreamMessageQueue, STREAM_BINARY_FRAME_MAX_BYTES, StreamMessageResult } from "./streamQueryMessage";

const socketConnection = async (socket: WebSocket, timeout = 10000) => {
  const isOpened = () => (socket.readyState === WebSocket.OPEN)

  if (socket.readyState !== WebSocket.CONNECTING) {
    return isOpened()
  }
  else {
    const intrasleep = 100
    const ttl = timeout / intrasleep // time to loop
    let loop = 0
    while (socket.readyState === WebSocket.CONNECTING && loop < ttl) {
      await new Promise(resolve => setTimeout(resolve, intrasleep))
      loop++
    }
    return isOpened()
  }
}

const createSuccessResponse = (
  data: JSONValue,
  runTime?: number,
): QueryResult => {
  return {
    data,
    runTime,
    success: true,
    code: QUERY_EXECUTION_OK,
  }
}

const createErrorResponse = (
  message: string,
): QueryResult => {
  return {
    message,
    data: "",
    success: false,
    code: QUERY_EXECUTION_ERROR,
  }
}

/** What the query reports for one frame of its socket; nothing for an ignored one. */
const messageResponse = (message: StreamMessageResult): QueryResult | undefined => {
  switch (message.kind) {
    case "json":
    case "binary":
      return createSuccessResponse(message.value);
    case "tooLarge":
      return createErrorResponse(
        trans("query.streamBinaryTooLarge", { size: message.size, limit: STREAM_BINARY_FRAME_MAX_BYTES })
      );
    case "invalid":
      return createErrorResponse(trans("query.streamInvalidMessage", { error: message.error }));
    case "ignored":
      return undefined;
    default: {
      const unhandled: never = message;
      return unhandled;
    }
  }
};

const childrenMap = {
  path: ParamsStringControl,
  destroySocketConnection: FunctionControl,
  isSocketConnected: stateComp<boolean>(false),
};

let StreamTmpQuery = simpleMultiComp(childrenMap);

StreamTmpQuery = withMethodExposing(StreamTmpQuery, [
  {
    method: {
      name: "broadcast",
      params: [{ name: "data", type: "JSON" }],
    },
    execute: (comp, params) => {
      return new Promise((resolve, reject) => {
        const tmpComp = (comp as unknown as StreamQuery);
        if(!tmpComp.getSocket()) {
          return reject('Socket message send failed')
        }
        tmpComp.broadcast(params[0]);
        resolve({});
      })
    },
  },
])

export class StreamQuery extends StreamTmpQuery {
  private socket: WebSocket | undefined;

  override getView() {
    return async (
      p: {
        args?: Record<string, unknown>,
        callback?: (result: QueryResult) => void
      }
    ): Promise<QueryResult> => {
      const children = this.children;

      try {
        const timer = performance.now();
        const socketUrl = children.path.children.text.getView();
        
        this.socket = new WebSocket(socketUrl);
        this.socket.onopen = () => {
          // console.log("[WebSocket] Connection established");
        }

        const queue = createStreamMessageQueue((message) => {
          const response = messageResponse(message);
          if (response) {
            p?.callback?.(response);
          }
        });
        this.socket.onmessage = (event) => {
          void queue(event.data);
        }

        this.socket.onclose = () => {
          // console.log(`[WebSocket] Connection closed`);
        }

        this.socket.onerror = (error) => {
          this.destroy()
          throw new Error(error as any)
        }

        const isConnectionOpen = await socketConnection(this.socket);
        
        if(!isConnectionOpen) {
          this.destroy();
          return createErrorResponse("Socket connection failed")
        }

        this.dispatch(
          multiChangeAction({
            isSocketConnected: this.children.isSocketConnected.changeValueAction(true),
          })
        );
        return createSuccessResponse(
          "Socket connection successfull",
          Number((performance.now() - timer).toFixed())
        )
      } catch (e) {
        this.destroy();
        return createErrorResponse((e as any).message || "")
      }
    };
  }

  propertyView(props: { datasourceId: string }) {
    return <PropertyView {...props} comp={this} />;
  }

  destroy() {
    this.socket?.close();
    this.dispatch(
      multiChangeAction({
        isSocketConnected: this.children.isSocketConnected.changeValueAction(false),
      })
    );
  }

  broadcast(data: any) {
    this.socket?.send(JSON.stringify(data));
  }

  getSocket() {
    return this.socket;
  }
}

const PropertyView = (props: { comp: InstanceType<typeof StreamQuery>; datasourceId: string }) => {
  const { comp } = props;

  return (
    <>
      <HttpPathPropertyView
        {...props}
        comp={comp}
        urlPlaceholder="wss://www.example.com/socketserver"
      />
    </>
  );
};
