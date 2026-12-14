import { TacoButton, CustomModal, Alert } from "lowcoder-design"
import { useState, useEffect } from "react";
import { useDispatch } from "react-redux";
import { updateAppMetaAction } from "redux/reduxActions/applicationActions";
import styled from "styled-components";
import { timestampToHumanReadable } from "util/dateTimeUtils";
import { HomeRes } from "./HomeLayout";
import { HomeResTypeEnum } from "../../types/homeRes";
import { updateFolder } from "../../redux/reduxActions/folderActions";
import {
  backFolderViewClick,
  handleAppEditClick,
  handleAppViewClick,
  handleFolderViewClick,
  handleMarketplaceAppViewClick,
  HomeResInfo,
} from "../../util/homeResUtils";
import { HomeResOptions } from "./HomeResOptions";
import { trans } from "../../i18n";
import { checkIsMobile } from "util/commonUtils";
import history from "util/history";
import { APPLICATION_VIEW_URL } from "constants/routesURL";
import { TypographyText } from "../../components/TypographyText";
import { useParams } from "react-router-dom";
import {FolderIcon} from "icons";
import { BrandedIcon } from "@lowcoder-ee/components/BrandedIcon";
import { Typography } from "antd";
import { default as Form } from "antd/es/form";
import { default as Input } from "antd/es/input";
import { default as AntdTypographyText } from "antd/es/typography/Text";
import { MultiIconDisplay } from "@lowcoder-ee/comps/comps/multiIconDisplay";
import { FormStyled } from "../setting/idSource/styledComponents";
import { appListLabel, isPlainAppTitle } from "./appListLabel";

const ExecButton = styled(TacoButton)`
  width: 52px;
  height: 24px;
  padding: 5px 12px;
  margin-right: 10px;
  background: var(--admin-tint);
  border: 1px solid var(--admin-line);
  border-radius: 4px;
  font-weight: 500;
  color: var(--admin-link);

  &:hover {
    background: var(--admin-hover);
    border: 1px solid var(--admin-line-hover);
    color: var(--admin-link);
  }

  @media screen and (max-width: 500px) {
    margin-right: 0;
  }
`;

const Wrapper = styled.div`
  border: 1px solid var(--admin-line, #e9e0ee);
  border-radius: 12px;
  padding: 18px 12px;
  background: white;
  min-height: 116px;
  transition: border-color 150ms, box-shadow 150ms;
  &:hover, &:focus-within { border-color: var(--admin-line-hover); box-shadow: 0 6px 20px #0000000a; }
`;

const Card = styled.div`
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr);
  gap: 14px 8px;
  align-items: center;
  height: 100%;
  width: 100%;
  
  padding: 0 10px;

  button {
    opacity: 1;
  }

  &:hover {
    button {
      opacity: 1;
    }
  }

  @media screen and (max-width: 500px) {
    button {
      opacity: 1;
    }

    padding: 0;
    display: grid;
    grid-template-columns: 42px minmax(0, 1fr);
    gap: 14px 8px;
  }
`;

const CardInfo = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  margin-left: 0;
  white-space: normal;
  width: auto;
  height: 100%;
  flex-grow: 1;
  cursor: pointer;
  padding-right: 0;

  .ant-typography {
    padding: 2px 2px 8px 2px;
    white-space: normal; overflow-wrap: anywhere; line-height: 1.4;
  }
  @media (max-width: 500px) {
    width: auto; margin-left: 0; padding-right: 0; min-height: 0;
    .ant-typography { white-space: normal; overflow-wrap: anywhere; line-height: 1.4; }
  }
`;

const AppTimeOwnerInfoLabel = styled.div`
  font-size: 13px;
  color: var(--admin-muted);
  line-height: 15px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

const OperationWrapper = styled.div`
  display: flex;
  grid-column: 1 / -1;
  justify-content: flex-end;
  align-items: center;
  padding-right: 10px;

  @media (max-width: 500px) { grid-column: 1 / -1; justify-content: flex-end; padding-right: 0; gap: 8px; }
`;

export const StyledTypographyText = styled(AntdTypographyText)`
  font-size: 14px;
  color: var(--admin-ink);
  line-height: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  display: block;

  &:hover {
  color: var(--admin-link);
  }
`;

const MONTH_MILLIS = 30 * 24 * 60 * 60 * 1000;

interface UpdateAppModalProps {
  visible: boolean;
  onCancel: () => void;
  onOk: (values: any) => void;
  res: HomeRes;
  folderId?: string;
}

export function UpdateAppModal({ visible, onCancel, onOk, res, folderId }: UpdateAppModalProps) {
  const [detailsForm] = Form.useForm();

  // Reset form values when res changes
  useEffect(() => {
    if (res && visible) {
      detailsForm.setFieldsValue({
        appName: res.name,
        title: res.title
      });
    }
  }, [res, visible, detailsForm]);

  return (
    <CustomModal
      title={trans("home.updateAppName")}
      open={visible}
      destroyOnHidden
      onCancel={onCancel}
      showCancelButton={false}
      showOkButton
      width="440px"
      okText={trans("finish")}
      onOk={() => {
        detailsForm.validateFields().then((values) => {
          onOk(values);
        }).catch((errorInfo) => {
          console.error('Validation failed:', errorInfo);
        });
      }}
    >
      <FormStyled
        form={detailsForm}
        name="general"
        layout="vertical"
        style={{ maxWidth: '100%' }}
        autoComplete="off"
      >
        {isPlainAppTitle(res.title) &&
          <Alert label={trans("home.titleUpdateWarning")} type="warning" />}
        <br/>

        <Form.Item label={trans("home.name")} name="appName">
          <Input/>
        </Form.Item>

        {isPlainAppTitle(res.title) && (
          <Form.Item label={trans("title")} name="title">
            <Input disabled />
          </Form.Item>
        )}

      </FormStyled>
    </CustomModal>
  );
}

export function HomeResCard(props: { res: HomeRes; onMove: (res: HomeRes) => void; setModify:any; modify: boolean }) {
  const { res, onMove, setModify, modify } = props;
  const [dialogVisible, setDialogVisible] = useState(false)
  const dispatch = useDispatch();

  const { folderId } = useParams<{ folderId: string }>();

  const subTitle = trans("home.resCardSubTitle", {
    time: timestampToHumanReadable(res.lastModifyTime, MONTH_MILLIS),
    creator: res.creator,
  });

  const resInfo = HomeResInfo[res.type];

  if (!resInfo) {
    return null;
  }

  var iconColor = "#444";
  if (res.type === HomeResTypeEnum.Application) {
    iconColor = "#2650cf";
  }
  else if (res.type === HomeResTypeEnum.Module) {
    iconColor = "#cf9e26";
  }
  else if (res.type === HomeResTypeEnum.NavLayout || res.type === HomeResTypeEnum.MobileTabLayout) {
    iconColor = "#af41ff";
  }
  const Icon = resInfo.icon;

  const handleModalOk = (values: any) => {
    if (res.type === HomeResTypeEnum.Folder) {
      // Update folder
      dispatch(updateFolder({ id: res.id, name: values.appName || res.name }));
    } else {
      // Update application
      dispatch(
        updateAppMetaAction({ applicationId: res.id, name: values.appName || res.name, folderId: folderId })
      );
    }
    
    setDialogVisible(false);
    setTimeout(() => {
      setModify(!modify);
    }, 200);
  };

  return (
    <>
      <UpdateAppModal
        visible={dialogVisible}
        onCancel={() => setDialogVisible(false)}
        onOk={handleModalOk}
        res={res}
        folderId={folderId}
      />

      <Wrapper>
        <Card>
          {res.icon ? 
            <MultiIconDisplay 
            identifier={res.icon && typeof res.icon === 'string' ? res.icon : '/icon:antd/appstoreoutlined'} 
            width="30px" 
            height="30px" 
            style={{ 
              marginRight: "6px", 
              flexShrink: 0, 
              color: "var(--admin-link)"
              }} 
            /> :
            Icon && (
              <BrandedIcon>
                <Icon width={"42px"} height={"42px"} style={
                  { 
                    color: iconColor,
                    marginRight: "10px", 
                    flexShrink: 0 
                  }
                } />
              </BrandedIcon>
            )
          }
          <CardInfo
            role="button"
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.currentTarget.click(); } }}
            onClick={(e) => {
              if (res.type === HomeResTypeEnum.Folder) {
                handleFolderViewClick(res.id);
              } else {
                if (checkIsMobile(window.innerWidth)) {
                  history.push(APPLICATION_VIEW_URL(res.id, "view"));
                  return;
                }
                if(res.isMarketplace) {
                  handleMarketplaceAppViewClick(res.id);
                  return;
                }
                res.isEditable ? handleAppEditClick(e, res.id) : handleAppViewClick(res.id);
              }
            }}
          >
            <StyledTypographyText> 
              {appListLabel(res)}
            </StyledTypographyText>

            {res?.description 
              && <Typography.Text 
                  type="secondary" 
                  style={{ fontSize: 12, textWrap: "wrap"}}
                  >
                {res.description.length > 150 ? res.description.substring(0, 150) + '...' : res.description}
            </Typography.Text>}

            <AppTimeOwnerInfoLabel title={subTitle}>{subTitle}</AppTimeOwnerInfoLabel>
          </CardInfo>
          <OperationWrapper>
            {/* {res.isEditable && (
              <EditButton onClick={(e) => handleAppEditClick(e, res.id)} buttonType="primary">
                {trans("edit")}
              </EditButton>
            )} */}
            <ExecButton
              onClick={() =>
                res.type === HomeResTypeEnum.Folder
                  ? handleFolderViewClick(res.id)
                  : res.isMarketplace
                  ? handleMarketplaceAppViewClick(res.id)
                  : handleAppViewClick(res.id)
              }
            >
              {trans("view")}
            </ExecButton>
            <HomeResOptions
              res={res}
              onRename={() => setDialogVisible(true)}
              onMove={(res) => onMove(res)}
              setModify={setModify}
              modify={modify}
            />
          </OperationWrapper>
        </Card>
      </Wrapper>
    </>
  );
}

export function Back(props: { mode: string; parentPath?: string; parentLabel?: string }) {
  const { mode, parentPath, parentLabel } = props;
  return mode === "folder" ?
      <Wrapper style={{cursor: "pointer"}}>
        <Card>
          <FolderIcon width={"42px"} height={"42px"} style={
            {
              marginRight: "10px",
              flexShrink: 0
            }
          } />
          <CardInfo
            role="button"
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.currentTarget.click(); } }}
              onClick={() => {
                backFolderViewClick(parentPath);
              }}
          >
            <StyledTypographyText>{parentLabel}</StyledTypographyText>
            <AppTimeOwnerInfoLabel title="">..</AppTimeOwnerInfoLabel>
          </CardInfo>
        </Card>
      </Wrapper>
      : <></>;
}
