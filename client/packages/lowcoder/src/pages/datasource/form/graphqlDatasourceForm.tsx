import { Rule, default as Form } from "antd/es/form";
import { default as Input } from "antd/es/input";
import { HttpConfig } from "api/datasourceApi";
import {
  DatasourceForm,
  FormInputItem,
  FormInputPasswordItem,
  FormKeyValueItem,
  FormSection,
  FormSectionLabel,
  FormSelectItem,
} from "lowcoder-design";
import { trans } from "i18n";
import React, { useState } from "react";
import {
  AdvancedSettingFormSectionLabel,
  CertValidationFormItem,
  DatasourceNameFormInputItem,
  encryptedPlaceholder,
  ForwardCookiesFormItem,
  GeneralSettingFormSectionLabel,
} from "../form";
import { DatasourceFormProps } from "./datasourceFormRegistry";
import { hasStoredAuthPassword } from "./storedAuthPassword";
import { useHostCheck } from "./useHostCheck";
import { useSelector } from "react-redux";
import { getUser } from "redux/selectors/usersSelectors";
import { httpUrlRule } from "./urlRules";
import { AuthType, authTypeOptions } from "./httpDatasourceForm";

const UrlRules: Rule[] = [
  { required: true, message: trans("query.urlRequiredMessage") },
  {
    pattern: new RegExp("https?:\\/\\/"),
    message: trans("query.httpRequiredMessage"),
  },
  httpUrlRule,
];

export const GraphqlDatasourceForm = (props: DatasourceFormProps) => {
  const { form, datasource } = props;
  const datasourceConfig = datasource?.datasourceConfig as HttpConfig;

  // here we get the Auth Sources from a user to enable user impersonation
  const userAuthSources = useSelector(getUser).connections?.filter(authSource => authSource.source !== "EMAIL");;
  const userAuthSourcesOptions = userAuthSources?.map(item => ({
    label: item.source,
    value: item.authId
  })) || [];

  const [authType, setAuthType] = useState(datasourceConfig?.authConfig?.type);
  const [authId, setAuthId] = useState(datasourceConfig?.authConfig?.authId);

  const hostRule = useHostCheck();

  const UsernameFormItem = (
    <FormInputItem
      name={"username"}
      label={trans("query.userName")}
      initialValue={(datasourceConfig?.authConfig as any)?.username}
      required={true}
      rules={[{ required: true, message: trans("query.userNameRequiredMessage") }]}
      labelWidth={142}
    />
  );

  const PasswordFormItem = (
    <FormInputPasswordItem
      name={"password"}
      label={trans("query.password")}
      initialValue={(datasourceConfig?.authConfig as any)?.password}
      required={true}
      rules={[{ required: !hasStoredAuthPassword(datasourceConfig), message: trans("query.passwordRequiredMessage") }]}
      labelWidth={142}
      // eslint-disable-next-line only-ascii/only-ascii
      placeholder={hasStoredAuthPassword(datasourceConfig) ? encryptedPlaceholder : "••••••••••••"}
    />
  );

  const showAuthItem = (type: AuthType) => {
    switch (type) {
      case "BASIC_AUTH":
        return (
          <>
            {UsernameFormItem}
            {PasswordFormItem}
          </>
        );
      case "DIGEST_AUTH":
        return (
          <>
            {UsernameFormItem}
            {PasswordFormItem}
          </>
        );
    }
  };

  const showUserAuthSourceSelector = () => {
    if (authType === "OAUTH2_INHERIT_FROM_LOGIN") {
      return (
        <FormSelectItem
          name={"authId"}
          label="User Authentication Source"
          options={userAuthSourcesOptions}
          initialValue={datasourceConfig?.authConfig?authId : null}
          afterChange={(value) => setAuthId(value) }
          labelWidth={142}
        />
      );
    }
    return null;
  };

  return (
    <DatasourceForm form={form} preserve={false}>
      {/* fields of an API-created data source that this form has no input for: registered only when a saved data source is edited (a create form must not inherit them), so an edit sends them back unchanged */}
      {datasource && (
        <Form.Item noStyle name="body" initialValue={(datasourceConfig as any)?.body}>
          <Input hidden />
        </Form.Item>
      )}
      {datasource && (
        <Form.Item noStyle name="bodyFormData" initialValue={(datasourceConfig as any)?.bodyFormData}>
          <Input hidden />
        </Form.Item>
      )}
      <FormSection $size={props.size}>
        <DatasourceNameFormInputItem
          placeholder={"My Graphql1"}
          initialValue={datasource?.name}
          labelWidth={142}
        />
      </FormSection>

      <FormSection $size={props.size}>
        <GeneralSettingFormSectionLabel />
        <FormInputItem
          name={"url"}
          label="URL"
          required={true}
          placeholder={"https://example.com"}
          initialValue={datasourceConfig?.url}
          rules={[...UrlRules, hostRule]}
          labelWidth={142}
        />
        <FormKeyValueItem
          name={"headers"}
          label={"Headers"}
          initialValue={datasourceConfig?.headers}
          labelWidth={142}
        />
        <FormKeyValueItem
          name={"params"}
          label={"Parameters"}
          initialValue={datasourceConfig?.params}
          labelWidth={142}
        />
      </FormSection>

      <FormSection $size={props.size}>
        <FormSectionLabel>{trans("query.authentication")}</FormSectionLabel>
        <FormSelectItem
          name={"authConfigType"}
          label={trans("query.authenticationType")}
          options={authTypeOptions()}
          initialValue={datasourceConfig?.authConfig?.type ?? "NO_AUTH"}
          afterChange={(value) => setAuthType(value)}
          labelWidth={142}
        />
        {showUserAuthSourceSelector()}
        {showAuthItem(authType as AuthType)}
      </FormSection>

      <FormSection $size={props.size}>
        <AdvancedSettingFormSectionLabel />
        <CertValidationFormItem datasource={props.datasource} />
        <ForwardCookiesFormItem datasource={props.datasource} />
      </FormSection>
    </DatasourceForm>
  );
};
