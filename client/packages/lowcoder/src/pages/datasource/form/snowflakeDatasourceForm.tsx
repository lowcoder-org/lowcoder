import React, { useState } from "react";
import {
  DatasourceForm,
  FormInputItem,
  FormInputPasswordItem,
  FormKeyValueItem,
  FormSection,
  FormSelectItem,
  FormTextAreaItem,
} from "lowcoder-design";
import { SnowflakeAuthType, SnowflakeConfig } from "api/datasourceApi";
import { DatasourceFormProps } from "./datasourceFormRegistry";
import {
  DatabaseFormInputItem,
  DatasourceNameFormInputItem,
  encryptedPlaceholder,
  GeneralSettingFormSectionLabel,
  HostFormInputItem,
  PasswordFormInputItem,
  UserNameFormInputItem,
} from "../form";
import { FormInstance } from "antd/es/form";
import { fromPairs, omit, pick, toPairs } from "lodash";
import { trans } from "i18n";

const OUTSIDE_EXT_FIELDS = ["schema", "warehouse", "role"];

/** The mode of a data source that names none (the server's default). */
const DEFAULT_AUTH_TYPE: SnowflakeAuthType = "PASSWORD";
const KEY_PAIR_AUTH_TYPE: SnowflakeAuthType = "KEY_PAIR";
const PRIVATE_KEY_PLACEHOLDER = "-----BEGIN PRIVATE KEY-----\nYOUR PRIVATE KEY\n-----END PRIVATE KEY-----";

const snowflakeAuthTypeOptions = () =>
  [
    { label: trans("snowflake.authTypePassword"), value: DEFAULT_AUTH_TYPE },
    { label: trans("snowflake.authTypeKeyPair"), value: KEY_PAIR_AUTH_TYPE },
  ] as const;

export const SnowflakeDatasourceForm = (props: DatasourceFormProps) => {
  const { form, datasource } = props;
  const datasourceConfig = datasource?.datasourceConfig as SnowflakeConfig;
  const storedAuthType = datasourceConfig?.authType ?? DEFAULT_AUTH_TYPE;
  const [authType, setAuthType] = useState<SnowflakeAuthType>(storedAuthType);
  const usesKeyPair = authType === KEY_PAIR_AUTH_TYPE;
  // a stored key is kept when the field stays empty, so only a data source without one needs it
  const storesKey = storedAuthType === KEY_PAIR_AUTH_TYPE;

  return (
    <DatasourceForm form={form} preserve={false}>
      <FormSection $size={props.size}>
        <DatasourceNameFormInputItem
          placeholder={"My Snowflake1"}
          initialValue={datasource?.name}
        />
      </FormSection>

      <FormSection $size={props.size}>
        <GeneralSettingFormSectionLabel />
        <HostFormInputItem
          initialValue={datasourceConfig?.host}
          label={<span style={{ whiteSpace: "nowrap" }}>Account Identifier</span>}
          placeholder={"e.g. xy-12345"}
          help={
            <>
              <div style={{ wordBreak: "break-word" }}>
                &lt;account_identifier&gt;.snowflakecomputing.com
              </div>
              {trans("snowflake.accountIdentifierTooltip")}
              <a
                href="https://docs.snowflake.com/en/user-guide/admin-account-identifier"
                target="_blank"
              >
                Account Identifiers
              </a>
            </>
          }
        />
        <DatabaseFormInputItem
          database={datasourceConfig?.database}
          label={"Database"}
          placeholder={"database"}
        />
        <FormInputItem
          name={"schema"}
          label={"Schema"}
          placeholder={"schema"}
          initialValue={datasourceConfig?.extParams?.["schema"]}
        />
        <FormInputItem
          name={"warehouse"}
          label={"Warehouse"}
          placeholder={"warehouse"}
          initialValue={datasourceConfig?.extParams?.["warehouse"]}
        />
        <FormInputItem
          name={"role"}
          label={"User role"}
          placeholder={"PUBLIC"}
          initialValue={datasourceConfig?.extParams?.["role"]}
        />
        <FormSelectItem
          name={"authType"}
          label={trans("snowflake.authType")}
          options={snowflakeAuthTypeOptions()}
          initialValue={storedAuthType}
          afterChange={(value) => setAuthType(value)}
        />
        <UserNameFormInputItem
          initialValue={datasourceConfig?.username}
          requiredMessage={usesKeyPair ? trans("snowflake.userNameRequireMsg") : undefined}
        />
        {usesKeyPair ? (
          <>
            <FormTextAreaItem
              name={"privateKey"}
              label={trans("snowflake.privateKey")}
              required={!storesKey}
              placeholder={storesKey ? encryptedPlaceholder : PRIVATE_KEY_PLACEHOLDER}
              rules={[{ required: !storesKey, message: trans("snowflake.privateKeyRequireMsg") }]}
              autoSize={{ minRows: 2, maxRows: 6 }}
            />
            <FormInputPasswordItem
              name={"privateKeyPassphrase"}
              label={trans("snowflake.privateKeyPassphrase")}
              placeholder={storesKey ? encryptedPlaceholder : ""}
              // the stored passphrase belongs to the stored key: the server keeps it while the key is blank, so a new one needs a new key
              rules={[
                ({ getFieldValue }) => ({
                  validator: (_, value) =>
                    value && storesKey && !String(getFieldValue("privateKey") ?? "").trim()
                      ? Promise.reject(new Error(trans("snowflake.privateKeyPassphraseNeedsKeyMsg")))
                      : Promise.resolve(),
                }),
              ]}
            />
          </>
        ) : (
          <PasswordFormInputItem datasource={datasource} />
        )}
        <FormKeyValueItem
          name={"extParams"}
          label={<span style={{ whiteSpace: "nowrap" }}>Extra parameters</span>}
          help={
            <a href="https://docs.snowflake.com/en/user-guide/jdbc-configure" target="_blank">
              {trans("snowflake.extParamsTooltip")}
            </a>
          }
          initialValue={toPairs(omit(datasourceConfig?.extParams, OUTSIDE_EXT_FIELDS)).map((p) => ({
            key: p[0],
            value: p[1],
          }))}
        />
      </FormSection>
    </DatasourceForm>
  );
};

export const getSnowflakeFormParams = (form: FormInstance) => {
  return {
    ...omit(form.getFieldsValue(), ["name", ...OUTSIDE_EXT_FIELDS]),
    extParams: {
      ...fromPairs(
        form
          .getFieldsValue()
          ["extParams"].map((p: { key: string; value: string }) => [p.key, p.value])
      ),
      ...pick(form.getFieldsValue(), OUTSIDE_EXT_FIELDS),
    },
  };
};
