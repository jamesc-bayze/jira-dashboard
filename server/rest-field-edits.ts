import { z } from 'zod';
import type { Connection } from '../shared/contracts';
import { assertRestConnection } from '../shared/connection-mode';
import { fieldIds } from '../shared/field-edits';
import { parseBoardUrl, timeoutSignal } from './jira';
import { authorization, loadCredentials } from './credentials';
import { metadataFetch } from './metadata-cache';
import { rejectedResponse } from './operation-errors';
import { userChoices, type EditAdapter } from './field-edits';

export async function restFieldEditor(
  config: Connection,
  key: string,
  fetcher: typeof fetch = metadataFetch,
): Promise<EditAdapter> {
  assertRestConnection(config);
  const { site } = parseBoardUrl(config.boardUrl);
  const tenant = await fetcher(site + '/_edge/tenant_info', {
    redirect: 'error',
    signal: timeoutSignal(15000),
  });
  if (!tenant.ok) throw Error('Cannot resolve the Jira site.');
  const { cloudId } = z.object({ cloudId: z.string().uuid() }).parse(await tenant.json());
  const base = 'https://api.atlassian.com/ex/jira/' + cloudId + '/rest/api/3/';
  const path = 'issue/' + encodeURIComponent(key);
  async function request(url: string, fields?: Record<string, unknown>) {
    const auth = await loadCredentials(config.envPath);
    const response = await fetcher(base + url, {
      method: fields ? 'PUT' : 'GET',
      headers: {
        Authorization: authorization(auth),
        Accept: 'application/json',
        ...(fields ? { 'Content-Type': 'application/json' } : {}),
      },
      redirect: 'error',
      signal: timeoutSignal(30000),
      ...(fields ? { body: JSON.stringify({ fields }) } : {}),
    });
    if (!response.ok)
      throw rejectedResponse(
        response.status,
        'Jira field request failed (HTTP ' +
          response.status +
          '). Check the issue permissions and API token scopes.',
        response.headers.get('retry-after'),
      );
    if (!fields) return response.json();
  }
  return {
    async read() {
      const [issue, metadata] = await Promise.all([
        request(path + '?fields=' + fieldIds.join(',')),
        request(path + '/editmeta'),
      ]);
      return {
        values: z
          .object({ key: z.literal(key), fields: z.record(z.string(), z.unknown()) })
          .parse(issue).fields,
        metadata: z.object({ fields: z.record(z.string(), z.unknown()) }).parse(metadata).fields,
      };
    },
    users: async (query, accountId) =>
      userChoices(
        await request(
          'user/assignable/search?' +
            new URLSearchParams({
              issueKey: key,
              maxResults: '50',
              ...(accountId ? { accountId } : { query }),
            }),
        ),
      ),
    save: async (fields) => {
      await request(path, fields);
    },
  };
}
