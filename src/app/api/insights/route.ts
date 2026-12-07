import { guard, json } from '@/lib/api';
import { generateInsights, automationSuggestions } from '@/lib/insights';

export async function GET(req: Request) {
  const ctx = await guard(req, 'insights:view');
  if (ctx instanceof Response) return ctx;
  return json({
    insights: generateInsights(ctx.orgId),
    automations: automationSuggestions(ctx.orgId),
  });
}
