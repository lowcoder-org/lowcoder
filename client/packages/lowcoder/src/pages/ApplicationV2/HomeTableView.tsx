import { timestampToHumanReadable } from "../../util/dateTimeUtils";
import { Table } from "../../components/Table";
import { TacoButton } from "lowcoder-design/src/components/button"
import styled from "styled-components";
import { useDispatch } from "react-redux";
import {
  backFolderViewClick,
  handleAppEditClick,
  handleAppViewClick,
  handleFolderViewClick,
  handleMarketplaceAppViewClick,
  HomeResInfo,
} from "../../util/homeResUtils";
import { HomeResTypeEnum } from "../../types/homeRes";
import React, { useState } from "react";
import { updateFolder } from "../../redux/reduxActions/folderActions";
import { updateAppMetaAction } from "../../redux/reduxActions/applicationActions";
import { default as AntdTypographyText } from "antd/es/typography/Text";
import { HomeRes } from "./HomeLayout";
import { HomeResOptions } from "./HomeResOptions";
import { MoveToFolderModal } from "./MoveToFolderModal";
import { appListLabel, compareAppListLabels, compareAppListTexts } from "./appListLabel";
import { homeListSortFromSorter, PARENT_FOLDER_ROW_ID, sortOrderOf } from "./homeListSort";
import type { HomeListSort, HomeListSortColumn } from "../../util/localStorageUtil";
import { trans } from "../../i18n";
import { useParams } from "react-router-dom";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { BrandedIcon } from "@lowcoder-ee/components/BrandedIcon";
import { MultiIconDisplay } from "@lowcoder-ee/comps/comps/multiIconDisplay";
import { StyledTypographyText, UpdateAppModal } from "./HomeResCard";

const OperationWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
`;

const NameWrapper = styled.div`
  display: flex;
  align-items: center;
  font-size: 14px;
  color: var(--admin-ink);
`;

const SubColumnCell = styled.div`
  color: var(--admin-muted);
`;

const EditBtn = styled(TacoButton)`
  opacity: 1;
  width: 52px;
  height: 24px;
`;

/** A sort that the owner of the table applies: the table shows it and reports clicks, and does not reorder rows. */
export interface HomeTableRemoteSort {
  sort: HomeListSort | null;
  onChange: (sort: HomeListSort | null) => void;
}

export const HomeTableView = (props: { resources: HomeRes[], setModify?: any, modify?: boolean, mode?: string, parentPath?: string, parentLabel?: string, remoteSort?: HomeTableRemoteSort }) => {
  const {setModify, modify, resources, mode, parentPath, parentLabel, remoteSort} = props
  const dispatch = useDispatch();
  const { folderId } = useParams<{ folderId: string }>();

  const [needRenameRes, setNeedRenameRes] = useState<HomeRes | undefined>(undefined);
  const [needDuplicateRes, setNeedDuplicateRes] = useState<HomeRes | undefined>(undefined);
  const [needMoveRes, setNeedMoveRes] = useState<HomeRes | undefined>(undefined);
  const [updateModalVisible, setUpdateModalVisible] = useState(false);
  const [currentRes, setCurrentRes] = useState<HomeRes | undefined>(undefined);

  const back: HomeRes = {
    key: PARENT_FOLDER_ROW_ID,
      id: PARENT_FOLDER_ROW_ID,
      name: parentLabel || "..",
      type: 4,
      creator: "",
      lastModifyTime: 0,
      isManageable: false,
      isDeletable: false
  }
  const tableResources = mode === "folder" ? [back, ...resources] : resources;

  /** The sort settings of a column: with `remoteSort` the rows are already in order, else the table compares them. */
  const sorting = (column: HomeListSortColumn, compare: (a: any, b: any) => number) =>
    remoteSort
      ? { key: column, sorter: true, sortOrder: sortOrderOf(remoteSort.sort, column) }
      : { key: column, sorter: compare };

  const handleModalOk = (values: any) => {
    if (currentRes) {
      if (currentRes.type === HomeResTypeEnum.Folder) {
        dispatch(updateFolder({ id: currentRes.id, name: values.appName || currentRes.name }));
      } else {
        dispatch(updateAppMetaAction({ applicationId: currentRes.id, name: values.appName || currentRes.name, folderId }));
      }
      
      setUpdateModalVisible(false);
      setTimeout(() => {
        setModify(!modify);
      }, 200);
    }
  };

  const handleRenameClick = (res: HomeRes) => {
    setCurrentRes(res);
    setUpdateModalVisible(true);
  };

  return (
    <>
      {currentRes && 
        <UpdateAppModal
        visible={updateModalVisible}
        onCancel={() => setUpdateModalVisible(false)}
        onOk={handleModalOk}
        res={currentRes}
        folderId={folderId}
      />}

      <Table
        style={{ padding: "8px 16px 16px" }}
        tableLayout={"auto"}
        scroll={{ x: 900 }}
        pagination={false}
        onChange={(_pagination, _filters, sorter, extra) => {
          if (extra.action === "sort") {
            remoteSort?.onChange(homeListSortFromSorter(sorter));
          }
        }}
        onRow={(record) => ({
          tabIndex: 0,
          onKeyDown: (event) => {
            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault(); event.currentTarget.click();
            }
          },
          onClick: (e) => {
            if ((record as HomeRes).id === back.id) {
              backFolderViewClick(parentPath)
            } else{
              const item = record as HomeRes;
              if (needRenameRes?.id === item.id || needDuplicateRes?.id === item.id) {
                return;
              }
              if (item.type === HomeResTypeEnum.Folder) {
                handleFolderViewClick(item.id);
              } else if(item.isMarketplace) {
                handleMarketplaceAppViewClick(item.id, item.isLocalMarketplace);
              } else {
                item.isEditable ? handleAppEditClick(e, item.id) : handleAppViewClick(item.id);
              }
            }
          },
        })}
        columns={[
          {
            title: trans("home.name"),
            dataIndex: "name",
            ellipsis: true,
            ...sorting("name", compareAppListLabels),
            render: (_, record) => {
              const item = record as HomeRes;
              const Icon = HomeResInfo[item.type].icon;
              return (
                <NameWrapper>
                  {item?.icon ? 
                    <MultiIconDisplay 
                    identifier={item.icon && typeof item.icon === 'string' ? item.icon : '/icon:antd/appstoreoutlined'} 
                    width="30px" 
                    height="30px" 
                    style={{ 
                      marginRight: "6px", 
                      flexShrink: 0, 
                      color: "var(--admin-link)"
                      }} 
                    /> : Icon && (
                    <BrandedIcon>
                      <Icon
                        width={"24px"}
                        height={"24px"}
                        style={{ marginRight: "10px", flexShrink: 0 }}
                      />
                    </BrandedIcon>
                  )}
                  <StyledTypographyText> 
                    {appListLabel(item)}
                  </StyledTypographyText>
                </NameWrapper>
              );
            },
          },
          {
            title: trans("home.type"),
            dataIndex: "type",
            ellipsis: true,
            width: "192px",
            ...sorting("type", (a, b) => {
              if (a.type === b.type) {
                return 0;
              }
              return a.type > b.type ? 1 : -1;
            }),
            render: (_, record) => (
              <SubColumnCell>
                {(record as HomeRes).id === back.id ? "" : HomeResInfo[(record as any).type as HomeResTypeEnum].name}
              </SubColumnCell>
            ),
          },
          {
            title: trans("home.creator"),
            dataIndex: "creator",
            ellipsis: true,
            ...sorting("creator", (a, b) => compareAppListTexts(a.creator ?? "", b.creator ?? "")),
            render: (text) => <SubColumnCell>{text}</SubColumnCell>,
          },
          {
            title: trans("home.desc"),
            dataIndex: "description",
            ellipsis: true,
            width: "250px",
            ...sorting("description", (a, b) => compareAppListTexts(a.description ?? "", b.description ?? "")),
            render: (text) => <SubColumnCell>{text}</SubColumnCell>,
          },
          {
            title: trans("home.lastModified"),
            dataIndex: "lastModifyTime",
            ellipsis: true,
            width: "192px",
            ...sorting("lastModifyTime", (a, b) => {
              if (a.lastModifyTime === b.lastModifyTime) {
                return 0;
              }
              return a.lastModifyTime > b.lastModifyTime ? 1 : -1;
            }),
            render: (text) => (
              <SubColumnCell>
                {timestampToHumanReadable(text, 30 * 24 * 60 * 60 * 1000)}
              </SubColumnCell>
            ),
          },
          {
            title: " ",
            dataIndex: "operation",
            fixed: "right",
            width: "180px",
            render: (text, record) => {
              const item = record as HomeRes;
              return (
                <OperationWrapper>
                  {item.isEditable && (
                    <EditBtn
                      style={{ marginRight: "12px" }}
                      className={"home-datasource-edit-button"}
                      buttonType={"primary"}
                      onClick={(e) => handleAppEditClick(e, item.id)}
                    >
                      {trans("edit")}
                    </EditBtn>
                  )}
                  <EditBtn
                    buttonType={"blue"}
                    className={"home-datasource-edit-button"}
                    onClick={(e) => {
                      e.stopPropagation();
                      return item.type === HomeResTypeEnum.Folder
                        ? handleFolderViewClick(item.id)
                        : item.isMarketplace
                        ? handleMarketplaceAppViewClick(item.id, item.isLocalMarketplace)
                        : handleAppViewClick(item.id);
                    }}
                    style={{ marginRight: "12px", display: item.id === back.id ? "none" : "block" }}
                  >
                    {trans("view")}
                  </EditBtn>
                  <HomeResOptions
                    res={item}
                    onDuplicate={(res) => setNeedDuplicateRes(res)}
                    onRename={(res) => handleRenameClick(res)}
                    onMove={(res) => setNeedMoveRes(res)}
                    setModify={setModify}
                    modify={modify!}
                  />
                </OperationWrapper>
              );
            },
          },
        ]}
        dataSource={tableResources}
      />
      <MoveToFolderModal source={needMoveRes} onClose={() => setNeedMoveRes(undefined)} setModify={setModify} modify={modify!} />
    </>
  );
};
