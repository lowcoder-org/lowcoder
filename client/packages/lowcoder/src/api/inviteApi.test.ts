import InviteApi from "api/inviteApi";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

const CONTRACTS: ApiContract[] = [
  {
    name: "getInvite posts without body and names the organization in the query",
    call: () => InviteApi.getInvite({ orgId: "org-1" }),
    method: "post",
    url: "/invitation",
    params: { orgId: "org-1" },
  },
  {
    name: "getInviteInfo reads the invitation by id",
    call: () => InviteApi.getInviteInfo({ invitationId: "inv-1" }),
    method: "get",
    url: "/invitation/inv-1",
  },
  {
    name: "acceptInvite reads the invite URL of the invitation (the server accepts on this GET)",
    call: () => InviteApi.acceptInvite({ invitationId: "inv-1" }),
    method: "get",
    url: "/invitation/inv-1/invite",
  },
  {
    name: "sendInvitations posts the e-mails and the organization to the e-mail invite URL",
    call: () => InviteApi.sendInvitations({ emails: ["a@b.c", "d@e.f"], orgId: "org-1" }),
    method: "post",
    url: "/invitation/email/invite",
    body: { emails: ["a@b.c", "d@e.f"], orgId: "org-1" },
  },
];

describe("InviteApi", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });
});
