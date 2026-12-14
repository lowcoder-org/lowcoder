import { badRequest } from "../../common/error";
import { userHeadersFor } from "../../common/outbound";
import { request, Variables, ClientError } from "graphql-request";

/**
 * `headers` are the request's own: the user's headers of the data source and the query are added below them.
 * graphql-request sets its JSON content type itself, after `headers`.
 */
export async function runGraphQL(
  endpoint: string,
  query: string,
  variables: Variables,
  headers: Record<string, string>
) {
  try {
    const own = headers ?? {};
    const added = userHeadersFor([...Object.keys(own), "content-type"]);
    const ret = await request(endpoint, query, variables, { ...added, ...own });
    return ret;
  } catch (e) {
    console.info(e);
    if (e instanceof ClientError) {
      throw badRequest(e.message);
    }
    throw e;
  }
}
