import styled from "styled-components";

export const ToolbarContainer = styled.div`
  padding: 12px;
  width: 100%;
`;

export const ToolbarRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-width: max-content;
  width: 100%;
`;

export const ToolbarIcons = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;

  .column-setting {
    width: 20px;
    cursor: pointer;
  }
`;


