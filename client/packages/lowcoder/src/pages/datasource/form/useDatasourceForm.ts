import { default as Form } from "antd/es/form";
import { DatasourceApi } from "../../../api/datasourceApi";
import _ from "lodash";
import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { getUser } from "../../../redux/selectors/usersSelectors";
import { createDatasource, updateDatasource } from "../../../redux/reduxActions/datasourceActions";
import { trans } from "i18n";
import { getSafeErrorMessage } from "api/apiUtils";
import { createMessage, ERROR_0 } from "constants/messages";
import { registryDataSourcePlugin } from "constants/queryConstants";
import { DatasourceType } from "@lowcoder-ee/constants/queryConstants";
import { Datasource, DatasourceRequest } from "@lowcoder-ee/constants/datasourceConstants";
import { getSnowflakeFormParams } from "pages/datasource/form/snowflakeDatasourceForm";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { withoutBlankPasswords } from "./storedAuthPassword";

/** The rejection of `form.validateFields()` carries the typed field values; the form already shows its field errors. */
const ignoreRejectedValidation = () => undefined;

export function useDatasourceForm() {
  const [testLoading, setTestLoading] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [isReadyToSubmit, setIsReadyToSubmit] = useState(true);
  const currentUser = useSelector(getUser);
  const orgId = currentUser.currentOrgId;
  const [form] = Form.useForm();
  const dispatch = useDispatch();

  return {
    testLoading: testLoading,
    createLoading: createLoading,
    form: form,
    isReadyToSubmit,
    setIsReadyToSubmit,
    genRequest: ({
      datasourceId,
      datasourceType,
    }: {
      datasourceId?: string;
      datasourceType: DatasourceType;
    }): DatasourceRequest => {
      let config = {
        ...(_.omit(form.getFieldsValue(), ["name"]) as any),
      };
      switch (datasourceType) {
        case "mongodb":
        case "redis":
          config = {
            ...config,
            usingUri: form.getFieldsValue()["usingUri"] === "uri",
          };
          break;
        case "restApi":
          config = {
            ...config,
            authConfig: {
              type: form.getFieldsValue()["authConfigType"],
              authId: form.getFieldsValue()["authId"],
              username: form.getFieldsValue()["username"],
              password: form.getFieldsValue()["password"],
            },
            sslConfig: {
              sslCertVerificationType: form.getFieldValue("sslCertVerificationType"),
              selfSignedCert: form.getFieldValue("selfSignedCert"),
            },
          };
          break;
        case "graphql":
          // like REST: the connector reads the username and password from its (basic and digest) auth config; an absent password keeps the stored one
          config = {
            ...config,
            authConfig: {
              type: form.getFieldsValue()["authConfigType"],
              authId: form.getFieldsValue()["authId"],
              username: form.getFieldsValue()["username"],
              password: form.getFieldsValue()["password"],
            },
            sslConfig: {
              sslCertVerificationType: form.getFieldValue("sslCertVerificationType"),
              selfSignedCert: form.getFieldValue("selfSignedCert"),
            },
          };
          break;
        case "oracle":
          if (form.getFieldsValue()["usingSid"]) {
            config["sid"] = config["serviceName"];
            delete config["serviceName"];
          }
          break;
        case "snowflake":
          config = getSnowflakeFormParams(form);
      }

      return {
        name: form.getFieldsValue()["name"],
        type: datasourceType,
        organizationId: orgId,
        id: datasourceId,
        // on an edit a blank password is "unchanged" (the server keeps the stored one for an absent entry, not for a blank one)
        datasourceConfig: datasourceId ? withoutBlankPasswords(config) : config,
      };
    },
    resolveTest: (request: DatasourceRequest) => {
      // a rejected validation holds the typed field values (passwords, keys): it is not logged, the form shows its field errors
      form.validateFields().then(() => {
        setTestLoading(true);
        messageInstance.destroy();

        DatasourceApi.testDatasource(request)
          .then((response) => {
            // a resolved network error (no response) or a status without a body carries no data
            if (!response?.data) {
              messageInstance.error(createMessage(ERROR_0));
              return;
            }
            // the message of a malformed body (a proxy's HTML page has none) falls back to the generic text
            const message = response.data.message;
            response.data.code === 1
              ? messageInstance.success(trans("query.connectSuccessfully"))
              : messageInstance.error(typeof message === "string" && message.trim() ? message : createMessage(ERROR_0));
          })
          .catch((e) => {
            messageInstance.error(getSafeErrorMessage(e));
          })
          .finally(() => setTestLoading(false));
      }, ignoreRejectedValidation);
    },
    resolveCreate: ({
      datasourceId,
      request,
      afterCreate,
    }: {
      datasourceId?: string;
      request: DatasourceRequest;
      afterCreate?: (datasource: Datasource) => void;
    }) => {
      form.validateFields().then(() => {
        setCreateLoading(true);
        messageInstance.destroy();

        const onSuccessCallback = (response: any) => {
          messageInstance.success(trans("query.saveSuccessfully"));
          const dataSource: Datasource = response.data.data;
          afterCreate?.(dataSource);
          if (dataSource.pluginDefinition) {
            registryDataSourcePlugin(dataSource.type, dataSource.id, dataSource.pluginDefinition);
          }
          setCreateLoading(false);
        };

        if (!datasourceId) {
          dispatch(createDatasource(request, onSuccessCallback, () => setCreateLoading(false)));
        } else {
          dispatch(updateDatasource(request, onSuccessCallback, () => setCreateLoading(false)));
        }
      }, ignoreRejectedValidation);
    },
  };
}
