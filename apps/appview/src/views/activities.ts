import type { actorActivities } from "@colibri-social/appview-db";
import { asNsid, asUriOrUndefined, COLLECTIONS, type social } from "@colibri-social/lexicons";
import { and, eq, getTableColumns, gt, inArray } from "drizzle-orm";
import type { AppContext } from "../context.js";
import { embedMediaUrl } from "../embed-token.js";

export type ActivityView = social.colibri.beta.presence.defs.ActivityView;
export type ActivityRow = typeof actorActivities.$inferSelect;

const proxiedImage = (ctx: AppContext, imageUrl: string | null): string | undefined => {
	return imageUrl
		? embedMediaUrl(
				{
					publicUrl: ctx.config.PUBLIC_URL,
					signingKey: ctx.config.SIGNING_KEY,
					nowSeconds: Math.floor(Date.now() / 1000),
				},
				"image",
				imageUrl,
			)
		: undefined;
};

const activityView = (ctx: AppContext, row: ActivityRow): ActivityView => {
	const activity = row.activity as social.colibri.beta.presence.activity.Main;

	return {
		key: asNsid(row.collection === COLLECTIONS.presenceActivity ? row.key : row.collection),
		title: activity.title,
		summary: activity.summary,
		link: activity.link,
		imageUri: asUriOrUndefined(proxiedImage(ctx, activity.imageUri ?? null)),
		details: activity.details,
		hasParty: row.partySessionId !== null,
		progress: activity.progress,
		service: activity.service && {
			name: activity.service.name,
			link: activity.service.link,
			iconUri: asUriOrUndefined(proxiedImage(ctx, activity.service.iconUri ?? null)),
		},
		expiresAt: activity.expiresAt,
	};
};

export const loadActivityViews = async (
	ctx: AppContext,
	dids: readonly string[],
): Promise<Map<string, ActivityView[]>> => {
	const { db, tables } = ctx.database;
	const out = new Map<string, ActivityView[]>();

	if (dids.length === 0) {
		return out;
	}

	const rows = await db
		.select(getTableColumns(tables.actorActivities))
		.from(tables.actorActivities)
		.innerJoin(tables.actorSettings, eq(tables.actorSettings.did, tables.actorActivities.did))
		.where(
			and(
				inArray(tables.actorActivities.did, [...dids]),
				eq(tables.actorSettings.shareActivity, true),
				gt(tables.actorActivities.expiresAt, new Date().toISOString()),
			),
		);

	for (const row of rows) {
		const entries = out.get(row.did) ?? [];
		const view = activityView(ctx, row);
		const existing = entries.findIndex((entry) => entry.key === view.key);

		if (existing === -1) entries.push(view);
		else if (row.collection === COLLECTIONS.presenceActivity) entries[existing] = view;

		out.set(row.did, entries);
	}

	return out;
};

export const loadActorActivities = async (
	ctx: AppContext,
	did: string,
): Promise<ActivityView[]> => {
	return (await loadActivityViews(ctx, [did])).get(did) ?? [];
};
