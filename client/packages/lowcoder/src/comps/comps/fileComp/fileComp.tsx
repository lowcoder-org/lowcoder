import { default as Button } from "antd/es/button";
import { default as AntdUpload } from "antd/es/upload";
import { default as Dropdown } from "antd/es/dropdown";
import { UploadFile, UploadProps, UploadChangeParam, UploadFileStatus, RcFile } from "antd/es/upload/interface";
import { Buffer } from "buffer";
import { v4 as uuidv4 } from "uuid";
import { darkenColor } from "components/colorSelect/colorUtils";
import { Section, sectionNames } from "components/Section";
import { IconControl } from "comps/controls/iconControl";
import { styleControl } from "comps/controls/styleControl";
import { AnimationStyle, AnimationStyleType, FileStyle, FileStyleType, heightCalculator, widthCalculator } from "comps/controls/styleControlConstants";
import { withMethodExposing } from "comps/generators/withMethodExposing";
import { hasIcon } from "comps/utils";
import { getComponentDocUrl } from "comps/utils/compDocUtil";
import { disabledPropertyView, hiddenPropertyView, showDataLoadingIndicatorsPropertyView } from "comps/utils/propertyUtils";
import { trans } from "i18n";
import _ from "lodash";
import log from "loglevel";
import mime from "mime";
import {
  changeValueAction,
  CompAction,
  multiChangeAction,
  RecordConstructorToComp,
  RecordConstructorToView,
} from "lowcoder-core";
import { UploadRequestOption } from "rc-upload/lib/interface";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import styled, { css } from "styled-components";
import { JSONObject, JSONValue } from "../../../util/jsonTypes";
import { BoolControl, BoolPureControl } from "../../controls/boolControl";
import {
  ArrayStringControl,
  BoolCodeControl,
  codeControl,
  NumberControl,
  StringControl,
} from "../../controls/codeControl";
import { dropdownControl } from "../../controls/dropdownControl";
import { changeEvent, eventHandlerControl } from "../../controls/eventHandlerControl";
import { stateComp, UICompBuilder, withDefault } from "../../generators";
import { CommonNameConfig, NameConfig, withExposingConfigs } from "../../generators/withExposing";
import { formDataChildren, FormDataPropertyView } from "../formComp/formDataConstants";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { CustomModal } from "lowcoder-design";
import { DraggerUpload } from "./draggerUpload";
import { ImageCaptureModal } from "./ImageCaptureModal";
import { useEditorStore } from "comps/editorStore";
import { checkIsMobile } from "@lowcoder-ee/util/commonUtils";
import { AutoHeightControl } from "@lowcoder-ee/comps/controls/autoHeightControl";

const FileSizeControl = codeControl((value) => {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string") {
    const str = value.trim();

    if (str === "") {
      return 0;
    }

    const strInNum = Number(str);
    if (!_.isNaN(strInNum)) {
      return strInNum;
    }

    const units = ["bytes", "kb", "mb", "gb", "tb"];
    const regExp = new RegExp("^\\d+\\s*[kmgt]b$", "i");
    if (regExp.test(str)) {
      const num: number = parseInt(str.match("^\\d+")?.[0] ?? "", 10);
      const exponent = units.findIndex((unit) => str.search(new RegExp(unit, "i")) !== -1);
      return num * Math.pow(1024, exponent);
    }
  }
  throw new TypeError(trans("file.typeErrorMsg", { value: typeof value }));
});

const ParseFileTooltip = (
  <>
    <div>{trans("file.parsedValueTooltip1")}</div>
    <div>{trans("file.parsedValueTooltip2")}</div>
  </>
);

const EventOptions = [
  changeEvent,
  {
    label: trans("event.parse"),
    value: "parse",
    description: trans("event.parseDesc"),
  },
] as const;

const validationChildren = {
  minSize: FileSizeControl,
  maxSize: FileSizeControl,
  maxFiles: NumberControl,
  fileNamePattern: StringControl,
};

export type CaptureResolution = "auto" | "1080p" | "720p" | "480p";

export const CaptureResolutionOptions = [
  { label: trans("file.captureResolutionAuto"), value: "auto" },
  { label: trans("file.captureResolution1080p"), value: "1080p" },
  { label: trans("file.captureResolution720p"), value: "720p" },
  { label: trans("file.captureResolution480p"), value: "480p" },
] as const;

export const RESOLUTION_CONSTRAINTS: Record<CaptureResolution, { width?: number; height?: number }> = {
  auto: {},
  "1080p": { width: 1920, height: 1080 },
  "720p": { width: 1280, height: 720 },
  "480p": { width: 640, height: 480 },
};

const commonChildren = {
  value: stateComp<Array<string | null>>([]),
  files: stateComp<JSONObject[]>([]),
  fileType: ArrayStringControl,
  showUploadList: BoolControl.DEFAULT_TRUE,
  disabled: BoolCodeControl,
  onEvent: eventHandlerControl(EventOptions),
  style: styleControl(FileStyle , 'style'),
  animationStyle: styleControl(AnimationStyle , 'animationStyle'),
  parseFiles: BoolPureControl,
  parsedValue: stateComp<Array<JSONValue | null>>([]),
  prefixIcon: withDefault(IconControl, "/icon:solid/arrow-up-from-bracket"),
  suffixIcon: IconControl,
  forceCapture: BoolControl,
  captureResolution: dropdownControl(CaptureResolutionOptions, "auto"),
  ...validationChildren,
};

const commonValidationFields = (children: RecordConstructorToComp<typeof validationChildren>) => [
  children.minSize.propertyView({
    label: trans("file.minSize"),
    placeholder: "1kb",
    tooltip: trans("file.minSizeTooltip"),
  }),
  children.maxSize.propertyView({
    label: trans("file.maxSize"),
    placeholder: "10kb",
    tooltip: trans("file.maxSizeTooltip"),
  }),
  children.fileNamePattern.propertyView({
    label: trans("file.fileNamePattern"),
    placeholder: trans("file.fileNamePatternPlaceholder"),
    tooltip: trans("file.fileNamePatternTooltip"),
  }),
];

export const commonProps = (
  props: RecordConstructorToView<typeof commonChildren> & {
    uploadType: "single" | "multiple" | "directory";
  }
): UploadProps => ({
  accept: props.fileType.toString(),
  multiple: props.uploadType === "multiple",
  directory: props.uploadType === "directory",
  showUploadList: props.showUploadList,
  customRequest: (options: UploadRequestOption) => options.onSuccess && options.onSuccess({}), // Override the default upload logic and do not upload to the specified server
});

export interface FileValidationOptions {
  minSize?: number;
  maxSize?: number;
  fileNamePattern?: string;
}


export const validateFile = (
  file: { name: string; size?: number },
  options: FileValidationOptions
): boolean | typeof AntdUpload.LIST_IGNORE => {
  // Empty file validation
  if (!file.size || file.size <= 0) {
    messageInstance.error(`${file.name} ` + trans("file.fileEmptyErrorMsg"));
    return AntdUpload.LIST_IGNORE;
  }

  // File size validation
  if (
    (!!options.minSize && file.size < options.minSize) ||
    (!!options.maxSize && file.size > options.maxSize)
  ) {
    messageInstance.error(`${file.name} ` + trans("file.fileSizeExceedErrorMsg"));
    return AntdUpload.LIST_IGNORE;
  }

  // File name pattern validation
  if (options.fileNamePattern) {
    try {
      const pattern = new RegExp(options.fileNamePattern);
      if (!pattern.test(file.name)) {
        messageInstance.error(`${file.name} ` + trans("file.fileNamePatternErrorMsg"));
        return AntdUpload.LIST_IGNORE;
      }
    } catch (e) {
      messageInstance.error(trans("file.invalidFileNamePatternMsg", { error: String(e) }));
      return AntdUpload.LIST_IGNORE;
    }
  }

  return true;
};

const getStyle = (style: FileStyleType) => {
  return css`
    .ant-btn {
      border-radius: ${style.radius};
      rotate: ${style.rotation};
      margin: ${style.margin};	
      padding: ${style.padding};	
      width: ${widthCalculator(style.margin)};	
      height: ${heightCalculator(style.margin)};
      font-family:${style.fontFamily};
      font-size:${style.textSize};
      font-weight:${style.textWeight};
      font-style:${style.fontStyle};
      border-width:${style.borderWidth};
      border-style:${style.borderStyle};
      text-decoration:${style.textDecoration};
      text-transform:${style.textTransform};
      text-transform:${style.textTransform};
    }

    .ant-btn:not(:disabled) {
      border-color: ${style.border};
      background: ${style.background};
      color: ${style.text};

      &:hover,
      &:focus {
        border-color: ${style.accent};
        color: ${style.accent};
      }

      &:active {
        border-color: ${darkenColor(style.accent, 0.1)};
        color: ${darkenColor(style.accent, 0.1)};
      }
    }
  `;
};

const StyledUpload = styled(AntdUpload)<{
  $style: FileStyleType;
  $animationStyle: AnimationStyleType;
}>`
  .ant-upload,
  .ant-btn {
    ${(props) => props.$animationStyle}
    width: 100%;
    display: inline-flex;
    justify-content: center;
    align-items: center;
    gap: 6px;

    > span {
      overflow: hidden;
      display: inline-flex;
      justify-content: flex-start;
      align-items: center;
      gap: 6px;
      min-height: 1px;
    }
  }
  ${(props) => props.$style && getStyle(props.$style)}
`;

const IconWrapper = styled.span`
  display: flex;
`;

const CustomModalStyled = styled(CustomModal)``;
const Error = styled.div``;
const Wrapper = styled.div``;

/**
 * The files of an antd upload list that are not committed to the component's `files` yet: the ones still uploading
 * and the ones already done that wait for the rest of their batch. A batch is committed once, when its last file is
 * done, so a done file has to stay in the controlled list until then. Dropping it loses it from the batch (#2220).
 * Matching is by uid; it does not look at status, so a file that failed stays pending as well.
 */
export function pendingUploads(fileList: UploadFile[], committed: ReadonlyArray<{ uid?: unknown }>) {
  const committedUids = new Set(committed.map((f) => f.uid));
  return fileList.filter((f) => !committedUids.has(f.uid));
}

export function resolveValue(files: UploadFile[]) {
  return Promise.all(
    files.map(
      (f) =>
        f.originFileObj
          ?.arrayBuffer()
          .then((a) => Buffer.from(a).toString("base64"))
          .catch(() => null) ?? null
    )
  );
}

export function resolveParsedValue(files: UploadFile[]) {
  return Promise.all(
    files.map(async (f) => {
      const XLSX = await import("xlsx");
      return (
        f.originFileObj
          ?.arrayBuffer()
          .then((a) => {
            const ext = mime.getExtension(f.originFileObj?.type ?? "");
            if (ext === "xlsx" || ext === "csv") {
              const workbook = XLSX.read(a, { raw: true, codepage: 65001 });
              return XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], {
                raw: false,
              });
            }
            const text = new TextDecoder("utf-8").decode(a);
            if (text) {
              return JSON.parse(text);
            }
            return null;
          })
          .catch(() => null) ?? null
      );
    })
  );
}

/** Files a component keeps at most when its "Max Files" is not set (0 or less): the limit the component has always had. */
const DEFAULT_MAX_FILES = 100;
const SINGLE_UPLOAD_MAX_FILES = 1;
const COMMITTED_FILE_FIELDS = ["uid", "name", "type", "size", "lastModified"];

/** What the upload state needs of the component's props. */
export interface UploadStateProps {
  files: any[];
  value: Array<string | null>;
  parsedValue: Array<any>;
  parseFiles: boolean;
  maxFiles: number;
  uploadType: "single" | "multiple" | "directory";
  dispatch: (action: CompAction) => void;
  onEvent: (eventName: string) => Promise<unknown[]>;
}

export function maxFilesOf(props: Pick<UploadStateProps, "uploadType" | "maxFiles">): number {
  if (props.uploadType === "single") {
    return SINGLE_UPLOAD_MAX_FILES;
  }
  return props.maxFiles <= 0 ? DEFAULT_MAX_FILES : props.maxFiles;
}

/** What encoding one file gives: its base64 `value` and, for a CSV, XLSX or JSON file, its `parsedValue`. */
interface EncodedFile {
  value: string | null;
  parsed: JSONValue | null;
}

function encodeFile(file: UploadFile): Promise<EncodedFile> {
  return Promise.all([resolveValue([file]), resolveParsedValue([file])]).then(([[value], [parsed]]) => ({
    value: value ?? null,
    parsed: parsed ?? null,
  }));
}

/**
 * The upload list of the file component and how a finished batch of files reaches the component's `files`, `value` and
 * `parsedValue`. Shared by the button and the drag area.
 *
 * A batch is committed once, when its last file is done and encoded. Until then its files stay in the controlled list
 * (a file dropped from it is lost from the batch, #2220), and they stay after the commit until `files` holds them: the
 * component's props follow a dispatch after a delay, and a selection made in that gap builds on this list. Encoding takes
 * time, so what happens meanwhile is handled here:
 * - the commit is built from the state at the moment it lands, not from the props of the render that started it, so a
 *   removal made meanwhile (`removedUids`) is not undone;
 * - a later batch's list holds the earlier batch's files too, so only the latest commit lands (`latestCommit`); a file is
 *   encoded once however many batches wait for it (`encodings`).
 * Not covered:
 * - `clearValue()` and the other methods that change `files` while a file is being encoded: the file that is still being
 *   encoded is committed afterwards;
 * - a removal in the moment between a commit and the update of the props that follows it (the props follow a dispatch after
 *   `ROOT_VIEW_UPDATE_DEBOUNCE`, at most `ROOT_VIEW_UPDATE_MAX_WAIT`, 100 ms): the removal is built on the props;
 * - switching the upload mode (button or drag area) while a file is being encoded: the other mode's hook has its own state.
 * A commit that is superseded is dropped whole.
 */
export function useUploadFiles(props: UploadStateProps) {
  const { files } = props;
  // The files of the current batch that are not in `files` yet (uploading, or done and waiting for the commit)
  const [uploadingFiles, setUploadingFiles] = useState<UploadFile[]>([]);
  const latestProps = useRef(props);
  latestProps.current = props;
  const latestCommit = useRef(0);
  const commitsInFlight = useRef(0);
  const removedUids = useRef(new Set<string>());
  const encodings = useRef(new Map<string, Promise<EncodedFile>>());

  // `files` is the source of truth; a pending file that is committed already is shown once
  const fileList = useMemo<UploadFile[]>(
    () => [
      ...(files.map((f) => ({ ...f, status: "done" as const })) as UploadFile[]),
      ...pendingUploads(uploadingFiles, files),
    ],
    [files, uploadingFiles]
  );
  const latestFileList = useRef(fileList);
  latestFileList.current = fileList;

  // a file that `files` holds needs no waiting entry and no encoding any more
  useEffect(() => {
    const committed = new Set(files.map((f) => f.uid));
    committed.forEach((uid) => encodings.current.delete(uid));
    setUploadingFiles((pending) => {
      const rest = pending.filter((f) => f.status === "uploading" || !committed.has(f.uid));
      return rest.length === pending.length ? pending : rest;
    });
  }, [files]);

  const removeFile = (uid: string) => {
    const current = latestProps.current;
    if (commitsInFlight.current > 0) {
      removedUids.current.add(uid); // a batch that is being encoded must not bring it back
    }
    encodings.current.delete(uid);
    setUploadingFiles((pending) => pending.filter((f) => f.uid !== uid));
    const index = current.files.findIndex((f) => f.uid === uid);
    if (index === -1) {
      return; // never committed: nothing to take out of the component's state
    }
    const without = <T,>(items: T[]) => [...items.slice(0, index), ...items.slice(index + 1)];
    current.dispatch(
      multiChangeAction({
        value: changeValueAction(without(current.value), false),
        files: changeValueAction(without(current.files), false),
        parsedValue: changeValueAction(without(current.parsedValue), false),
      })
    );
    current.onEvent("change");
  };

  const commitBatch = (uploaded: UploadFile[]) => {
    const commit = ++latestCommit.current;
    commitsInFlight.current++;
    const committedUids = new Set(latestProps.current.files.map((f) => f.uid));
    const toEncode = uploaded.filter((f) => !committedUids.has(f.uid));
    // the files stay in the list, as done, until `files` holds them: the next batch's list is built on this one
    setUploadingFiles(toEncode);
    Promise.all(
      toEncode.map((f) => {
        const known =
          encodings.current.get(f.uid) ??
          encodeFile(f).catch((error) => {
            encodings.current.delete(f.uid); // only a failed import of the parser rejects (an unreadable file encodes as null): not cached
            throw error;
          });
        encodings.current.set(f.uid, known);
        return known;
      })
    )
      .then((results) => {
        if (commit !== latestCommit.current) {
          return; // a later batch was selected meanwhile: its list holds all the files of this one
        }
        const now = latestProps.current;
        const encoded = new Map(toEncode.map((f, i) => [f.uid, results[i]]));
        const committedIndex = new Map(now.files.map((f, i) => [f.uid, i]));
        const next = uploaded
          // a file taken out meanwhile (removed in the list, or cleared by a method) is not brought back
          .filter((f) => !removedUids.current.has(f.uid) && (committedIndex.has(f.uid) || encoded.has(f.uid)))
          .slice(-maxFilesOf(now))
          .map((f) => {
            const at = committedIndex.get(f.uid);
            return at === undefined
              ? { file: _.pick(f, COMMITTED_FILE_FIELDS), ...encoded.get(f.uid)! }
              : { file: now.files[at], value: now.value[at] ?? null, parsed: now.parsedValue[at] ?? null };
          });
        now.dispatch(
          multiChangeAction({
            value: changeValueAction(next.map((n) => n.value), false),
            files: changeValueAction(next.map((n) => n.file), false),
            // with parsing off nothing is parsed for the component, and what an earlier upload parsed is dropped: an entry
            // that is kept would sit at the index of another file once `files` changes
            parsedValue: changeValueAction(now.parseFiles ? next.map((n) => n.parsed) : [], false),
          })
        );
        // a file that is not kept (beyond the maximum, or removed meanwhile) is never in `files`: it leaves the list, and a
        // failed file is not part of any batch; the kept ones leave the list when `files` holds them
        const keptUids = new Set(next.map((n) => n.file.uid));
        uploaded.filter((f) => !keptUids.has(f.uid)).forEach((f) => encodings.current.delete(f.uid));
        setUploadingFiles((pending) => pending.filter((f) => f.status !== "error" && (keptUids.has(f.uid) || f.status === "uploading")));
        now.onEvent("change");
        now.onEvent("parse");
      })
      .catch((error) => {
        log.error("file upload: reading the selected files failed", error);
      })
      .finally(() => {
        commitsInFlight.current--;
        if (commitsInFlight.current === 0) {
          removedUids.current.clear();
        }
      });
  };

  // the onChange callback of the antd upload runs on every state change of a file
  const handleOnChange = (param: UploadChangeParam) => {
    if (param.file.status === "removed") {
      removeFile(param.file.uid);
      return;
    }
    if (param.fileList.some((f) => f.status === "uploading")) {
      // a batch is committed when its last file is done, so the files done so far wait in the list
      setUploadingFiles(pendingUploads(param.fileList, latestProps.current.files));
      return;
    }
    commitBatch(param.fileList.filter((f) => f.status === "done"));
  };

  /** Adds a file that does not come from the antd upload (a captured photo) to the list as it is NOW, not as it was when the capture began. */
  const addFile = (file: UploadFile) => handleOnChange({ file, fileList: [...latestFileList.current, file] });

  return { fileList, handleOnChange, addFile };
}

// ImageCaptureModal moved to its own file for reuse

export const Upload = (
  props: RecordConstructorToView<typeof commonChildren> & {
    uploadType: "single" | "multiple" | "directory";
    text: string;
    dragHintText?: string;
    dispatch: (action: CompAction) => void;
    forceCapture: boolean;
    tabIndex?: number;
  },
) => {
  const { style } = props;
  const { fileList, handleOnChange, addFile } = useUploadFiles(props);
  const [showModal, setShowModal] = useState(false);
  const isMobile = checkIsMobile(window.innerWidth);

  // chrome86 bug: button children should not contain only empty span
  const hasChildren = hasIcon(props.prefixIcon) || !!props.text || hasIcon(props.suffixIcon);

  return (
    <>
      <StyledUpload
        capture={props.forceCapture}
        $animationStyle={props.animationStyle}
        {...commonProps(props)}
        $style={style}
        fileList={fileList}
        beforeUpload={(file) => validateFile(file, {
          minSize: props.minSize,
          maxSize: props.maxSize,
          fileNamePattern: props.fileNamePattern,
        })}
        onChange={handleOnChange}

      >
        <Button 
          disabled={props.disabled} 
          tabIndex={typeof props.tabIndex === 'number' ? props.tabIndex : undefined}
          onClick={(e) => {
            if (props.forceCapture && !isMobile) {
              e.preventDefault();
              e.stopPropagation();
              setShowModal(true);
            }
          }}
        >
          {hasChildren && (
            <span>
              {hasIcon(props.prefixIcon) && <IconWrapper>{props.prefixIcon}</IconWrapper>}
              {!!props.text && props.text}
              {hasIcon(props.suffixIcon) && <IconWrapper>{props.suffixIcon}</IconWrapper>}
            </span>
          )}
        </Button>
      </StyledUpload>

      <ImageCaptureModal
        showModal={showModal}
        captureResolution={props.captureResolution as CaptureResolution}
        onModalClose={() => setShowModal(false)}
        onImageCapture={async (image) => {
          setShowModal(false);
          const res: Response = await fetch(image);
          const blob: Blob = await res.blob();
          const file = new File([blob], "image.jpg", {type: 'image/jpeg'});
          const fileUid = uuidv4();
          const uploadFile = {
            uid: fileUid,
            name: file.name,
            type: file.type,
            size: file.size,
            lastModified: file.lastModified,
            lastModifiedDate: (file as any).lastModifiedDate,
            status: 'done' as UploadFileStatus,
            originFileObj: file as RcFile,
          };
          addFile(uploadFile)
        }}
      />
    </>
  );
};

const UploadTypeOptions = [
  { label: trans("file.single"), value: "single" },
  { label: trans("file.multiple"), value: "multiple" },
  { label: trans("file.directory"), value: "directory" },
] as const;

const UploadModeOptions = [
  { label: trans("file.button"), value: "button" },
  { label: trans("file.dragArea"), value: "dragArea" },
] as const;

const childrenMap = {
  text: withDefault(StringControl, trans("file.upload")),
  dragHintText: withDefault(StringControl, trans("file.dragAreaHint")),
  uploadType: dropdownControl(UploadTypeOptions, "single"),
  uploadMode: dropdownControl(UploadModeOptions, "button"),
  autoHeight: withDefault(AutoHeightControl, "auto"),
  tabIndex: NumberControl,
  ...commonChildren,
  ...formDataChildren,
};

let FileTmpComp = new UICompBuilder(childrenMap, (props, dispatch) => {
  const uploadMode = props.uploadMode;
  const autoHeight = props.autoHeight;
  
  if (uploadMode === "dragArea") {
    return <DraggerUpload {...props} dispatch={dispatch} autoHeight={autoHeight} />;
  }
  
  return <Upload {...props} dispatch={dispatch} />;
})
  .setPropertyViewFn((children) => {
    const editorModeStatus = useEditorStore((state) => state.editorModeStatus);
    return (
    <>
      <Section name={sectionNames.basic}>
        {children.text.propertyView({
          label: trans("text"),
        })}
        {children.uploadMode.propertyView({ 
          label: trans("file.uploadMode"),
          radioButton: true,
        })}
        {children.uploadMode.getView() === "dragArea" &&
          children.dragHintText.propertyView({
            label: trans("file.dragHintText"),
          })}
        {children.uploadType.propertyView({ label: trans("file.uploadType") })}
        {children.autoHeight.getPropertyView()}
      </Section>

      <FormDataPropertyView {...children} />

      {(editorModeStatus === "logic" || editorModeStatus === "both") && (
        <><Section name={sectionNames.validation}>
          {children.uploadType.getView() !== "single" && children.maxFiles.propertyView({ label: trans("file.maxFiles") })}
          {commonValidationFields(children)}
        </Section>
        <Section name={sectionNames.interaction}>
            {children.onEvent.getPropertyView()}
            {disabledPropertyView(children)}
            {hiddenPropertyView(children)}
            {showDataLoadingIndicatorsPropertyView(children)}
            {children.tabIndex.propertyView({ label: trans("prop.tabIndex") })}
          </Section>
          <Section name={sectionNames.advanced}>
              {children.fileType.propertyView({
              label: trans("file.fileType"),
              placeholder: '[".png"]',
              tooltip: (
                <>
                  {trans("file.reference")}{" "}
                  <a href={trans("file.fileTypeTooltipUrl")} target="_blank" rel="noreferrer">
                    {trans("file.fileTypeTooltip")}
                  </a>
                </>
              ),
            })}
            {children.prefixIcon.propertyView({ label: trans("button.prefixIcon") })}
            {children.suffixIcon.propertyView({ label: trans("button.suffixIcon") })}
            {children.forceCapture.propertyView({
              label: trans("file.forceCapture"),
              tooltip: trans("file.forceCaptureTooltip")
            })}
            {children.forceCapture.getView() && children.captureResolution.propertyView({
              label: trans("file.captureResolution"),
              tooltip: trans("file.captureResolutionTooltip"),
            })}
            {children.showUploadList.propertyView({ label: trans("file.showUploadList") })}
            {children.parseFiles.propertyView({
              label: trans("file.parseFiles"),
              tooltip: ParseFileTooltip,
              placement: "right",
            })}
          </Section>
        </>
      )}

      {(editorModeStatus === "layout" || editorModeStatus === "both") && (
        <>
          <Section name={sectionNames.style}>{children.style.getPropertyView()}</Section>
          <Section name={sectionNames.animationStyle} hasTooltip={true}>{children.animationStyle.getPropertyView()}</Section>
        </>
      )}
    </>
  );
  })
  .build();

  class FileImplComp extends FileTmpComp {
    override autoHeight(): boolean {
      // Both button and dragArea modes should respect the autoHeight setting
      const h = this.children.autoHeight.getView();
      return h;
    }
  }

const FileWithMethods = withMethodExposing(FileImplComp, [
  {
    method: {
      name: "clearValue",
      description: trans("file.clearValueDesc"),
      params: [],
    },
    execute: (comp) =>
      comp.dispatch(
        multiChangeAction({
          value: changeValueAction([], false),
          files: changeValueAction([], false),
          parsedValue: changeValueAction([], false),
        })
      ),
  },
  {
    method: {
      name: "clearValueAt",
      description: trans("file.clearValueAtDesc"),
      params: [{ name: "index", type: "number" }],
    },
    execute: (comp, params) => {
      const index = params[0] as number;
      const value = comp.children.value.getView();
      const files = comp.children.files.getView();
      const parsedValue = comp.children.parsedValue.getView();

      if (index < 0 || index >= files.length) {
        return;
      }

      comp.dispatch(
        multiChangeAction({
          value: changeValueAction(
            [...value.slice(0, index), ...value.slice(index + 1)],
            false
          ),
          files: changeValueAction(
            [...files.slice(0, index), ...files.slice(index + 1)],
            false
          ),
          parsedValue: changeValueAction(
            [...parsedValue.slice(0, index), ...parsedValue.slice(index + 1)],
            false
          ),
        })
      );
    },
  },
]);

export const FileComp = withExposingConfigs(FileWithMethods, [
  new NameConfig("value", trans("file.filesValueDesc")),
  new NameConfig(
    "files",
    (
      <>
        {trans("file.filesDesc")}
        {(() => {
          const url = getComponentDocUrl("file");
          if (url) {
            return (
              <>
                &nbsp;
                <a href={url} target="_blank" rel="noreferrer">
                  {trans("uiComp.fileUploadCompName")}
                </a>
              </>
            );
          }
        })()}
      </>
    )
  ),
  new NameConfig("parsedValue", ParseFileTooltip),
  ...CommonNameConfig,
]);
