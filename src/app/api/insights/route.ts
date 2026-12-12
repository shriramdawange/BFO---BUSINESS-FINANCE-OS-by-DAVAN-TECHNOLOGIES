import { guard, json } from '@/lib/api';
import { generateInsights, automationSuggestions } from '@/lib/insights';
import { aiEnabled, aiModel } from '@/lib/ai';

export async function GET(req: Request) {
  const ctx = await guard(req, 'insights:view');
  if (ctx instanceof Response) return ctx;
  return json({
    insights: generateInsights(ctx.orgId),
    automations: automationSuggestions(ctx.orgId),
    ai: { enabled: aiEnabled(), model: aiModel() },
  });
}
