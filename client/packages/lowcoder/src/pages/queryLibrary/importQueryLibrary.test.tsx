import { act, waitFor } from "@testing-library/react";
import { screen } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { renderAppPage } from "test/pagesMisc/pagesMisc.test.helpers";
import { importQueryLibrary } from "./importQueryLibrary";

const ORG_ID = "org-1";
const VALID_DSL = { query: { name: "from dsl", compType: "restApi", comp: { path: "/x" } } };

beforeEach(() => {
  stubMatchMedia(false);
  // the messages are shown by antd inside the page of the app
  renderAppPage(<div />);
});

function importFile(file: File) {
  const dispatch = jest.fn();
  const onError = jest.fn();
  const onFileSuccess = jest.fn();
  const onSuccess = jest.fn();
  importQueryLibrary({ dispatch, options: { file, onError, onSuccess: onFileSuccess }, orgId: ORG_ID, onSuccess });
  return { dispatch, onError, onFileSuccess, onSuccess };
}

const jsonFile = (content: unknown, name = "my.query.json") => new File([typeof content === "string" ? content : JSON.stringify(content)], name, { type: "application/json" });

describe("importQueryLibrary", () => {
  it("creates the library query from a valid file, named after the file without its extension", async () => {
    const { dispatch } = importFile(jsonFile(VALID_DSL));

    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
    const action = dispatch.mock.calls[0][0];
    expect(action.type).toBe(ReduxActionTypes.CREATE_QUERY_LIBRARY_INIT);
    expect(action.payload).toEqual({ name: "my.query", organizationId: ORG_ID, libraryQueryDSL: VALID_DSL });
  });

  it("falls back to the name inside the query for a file without an extension", async () => {
    const { dispatch } = importFile(jsonFile(VALID_DSL, "plainname"));

    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
    expect(dispatch.mock.calls[0][0].payload.name).toBe("from dsl");
  });

  it("reports the success and hands the response on when the library query is created", async () => {
    const { dispatch, onFileSuccess, onSuccess, onError } = importFile(jsonFile(VALID_DSL));
    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
    const response = { data: { data: { id: "q-1" } } };

    act(() => {
      dispatch.mock.calls[0][0].onSuccessCallback(response);
    });

    expect(await screen.findByText(trans("home.importSuccess"))).toBeInTheDocument();
    expect(onFileSuccess).toHaveBeenCalledWith(trans("success"));
    expect(onSuccess).toHaveBeenCalledWith(response);
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports an upload error when the library query cannot be created", async () => {
    const { dispatch, onError, onSuccess } = importFile(jsonFile(VALID_DSL));
    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));

    act(() => {
      dispatch.mock.calls[0][0].onErrorCallback();
    });

    expect(await screen.findByText(trans("home.fileUploadError"))).toBeInTheDocument();
    expect(onError).toHaveBeenCalledWith(new Error(trans("home.fileUploadError")));
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("rejects an empty file as an upload error", async () => {
    const { dispatch, onError } = importFile(jsonFile("", "empty.json"));

    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError).toHaveBeenCalledWith(new Error(trans("home.fileUploadError")));
    expect(await screen.findByText(trans("home.fileUploadError"))).toBeInTheDocument();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each([
    ["not a query at all", {}],
    ["null", null],
    ["a query without a type", { query: { name: "x" } }],
  ])("rejects %s as a format error", async (_name, content) => {
    const { dispatch, onError } = importFile(jsonFile(JSON.stringify(content)));

    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError).toHaveBeenCalledWith(new Error(trans("home.fileFormatError")));
    expect(await screen.findByText(trans("home.fileFormatError"))).toBeInTheDocument();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("reports the parse error of a file that is not json", async () => {
    const { dispatch, onError } = importFile(jsonFile("{ not json"));

    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    const error = onError.mock.calls[0][0] as Error;
    expect(error).toBeInstanceOf(SyntaxError);
    expect(await screen.findByText(trans("home.importError", { message: error.message }))).toBeInTheDocument();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
