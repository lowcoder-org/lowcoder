import React from "react";
import { DatasourceForm, FormInputItem, FormSection } from "lowcoder-design";
import { EsConfig, ListedConfig } from "../../../api/datasourceApi";
import { DatasourceFormProps } from "./datasourceFormRegistry";
import {
  DatasourceNameFormInputItem,
  GeneralSettingFormSectionLabel,
  PasswordFormInputItem,
  UserNameFormInputItem,
} from "../form";
import { trans } from "i18n";

export const EsDatasourceForm = (props: DatasourceFormProps) => {
  const { form, datasource } = props;
  const datasourceConfig = datasource?.datasourceConfig as ListedConfig<EsConfig>;

  return (
    <DatasourceForm form={form} preserve={false}>
      <FormSection $size={props.size}>
        <DatasourceNameFormInputItem
          placeholder={"My Elasticsearch1"}
          initialValue={datasource?.name}
        />
      </FormSection>

      <FormSection $size={props.size}>
        <GeneralSettingFormSectionLabel />
        <FormInputItem
          name={"connectionString"}
          label={trans("query.host")}
          initialValue={datasourceConfig?.connectionString}
          placeholder={"https://my-elasticsearch.com:8082"}
          extra={trans("query.connectionStringCredentialsHint")}
          required={true}
          rules={[
            {
              required: !datasourceConfig?.connectionString,
              message: trans("query.uriRequiredMessage"),
            },
          ]}
        />
        <UserNameFormInputItem initialValue={datasourceConfig?.username} />
        <PasswordFormInputItem datasource={datasource} />
      </FormSection>
    </DatasourceForm>
  );
};
