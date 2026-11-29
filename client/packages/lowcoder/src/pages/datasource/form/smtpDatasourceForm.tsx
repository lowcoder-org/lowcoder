import React from "react";
import { DatasourceForm, FormSection, FormSelectItem } from "lowcoder-design";
import { trans } from "i18n";
import { SmtpConfig, SmtpTlsMode } from "../../../api/datasourceApi";
import { DatasourceFormProps } from "./datasourceFormRegistry";
import {
  DatasourceNameFormInputItem,
  GeneralSettingFormSectionLabel,
  HostFormInputItem,
  PasswordFormInputItem,
  PortFormInputItem,
  UserNameFormInputItem,
} from "../form";

/** The mode of a data source that names none (the server's default). */
const DEFAULT_TLS_MODE: SmtpTlsMode = "STARTTLS";

const smtpTlsModeOptions = () =>
  [
    { label: trans("query.smtpTlsModeStartTls"), value: "STARTTLS" },
    { label: trans("query.smtpTlsModeStartTlsRequired"), value: "STARTTLS_REQUIRED" },
    { label: trans("query.smtpTlsModeSslTls"), value: "SSL_TLS" },
  ] as const;

export const SMTPDatasourceForm = (props: DatasourceFormProps) => {
  const { form, datasource } = props;
  const datasourceConfig = datasource?.datasourceConfig as SmtpConfig;

  return (
    <DatasourceForm form={form} preserve={false}>
      <FormSection $size={props.size}>
        <DatasourceNameFormInputItem placeholder={"My SMTP1"} initialValue={datasource?.name} />
      </FormSection>

      <FormSection $size={props.size}>
        <GeneralSettingFormSectionLabel />
        <HostFormInputItem initialValue={datasourceConfig?.host} />
        <PortFormInputItem initialValue={"25"} port={datasourceConfig?.port} />
        <FormSelectItem
          name={"tlsMode"}
          label={trans("query.smtpTlsMode")}
          options={smtpTlsModeOptions()}
          initialValue={datasourceConfig?.tlsMode ?? DEFAULT_TLS_MODE}
        />

        <UserNameFormInputItem initialValue={datasourceConfig?.username} />
        <PasswordFormInputItem datasource={datasource} />
      </FormSection>
    </DatasourceForm>
  );
};
