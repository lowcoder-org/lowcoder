import { reduxBatch } from "@manaflair/redux-batch";
import { TypedUseSelectorHook, useSelector as useReduxSelector } from "react-redux";
import { appReducer, AppState } from "@lowcoder-ee/redux/reducers";
import { applyMiddleware, createStore } from "redux";
import { composeWithDevTools } from "redux-devtools-extension/logOnlyInProduction";
import createSagaMiddleware from "redux-saga";
import { rootSaga } from "@lowcoder-ee/redux/sagas";
import { DEV_TOOLS_OPTIONS } from "redux/store/devToolsSanitizer";
import StoreRegistry from "redux/store/storeRegistry";

const sagaMiddleware = createSagaMiddleware();
const store = createStore(
  appReducer,
  composeWithDevTools(DEV_TOOLS_OPTIONS)(reduxBatch, applyMiddleware(sagaMiddleware))
);
sagaMiddleware.run(rootSaga);
StoreRegistry.registerStore(store);

export const reduxStore = store;
export const useSelector: TypedUseSelectorHook<AppState> = useReduxSelector;
