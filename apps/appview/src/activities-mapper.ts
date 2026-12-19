import {COLLECTIONS, social, toLexForm} from "@colibri-social/lexicons";
import {httpUrl} from "./activity-providers.js";
import type {ActivityRow as LegacyActivityRow} from "./views/activity.js";
import type {ActivityRow, ActivityView} from "./views/activities.js";
import type {ActivityKind} from "@colibri-social/appview-db";

const PRESENCE_MAX_WINDOW_MS = 30 * 60 * 1000;
const CLOCK_SLACK_MS = 2 * 60 * 1000;

export const TEAL_STATUS_COLLECTION = "fm.teal.actor.status";
export const TEAL_ALPHA_STATUS_COLLECTION = "fm.teal.alpha.actor.status";
export const ROCKSKY_STATUS_COLLECTION = "app.rocksky.actor.status";
export const ATRADIO_STATUS_COLLECTION = "fm.atradio.actor.status";
export const GAMES_STATUS_COLLECTION = "games.atmosphere.status";

const SELF = "self";
type RecordLocation = "self" | "newest";
export type ActivityMapper = {
    collection: string;
    source: RecordLocation;
    map: (record: unknown, nowMs: number) => social.colibri.beta.presence.activity.Main | null;
};

export const MAPPABLE_ACTIVITIES: readonly ActivityMapper[] = [
    {
        collection: COLLECTIONS.presenceActivity,
        source: SELF,
        map: mapColibriActivity,
    },
    {
        collection: TEAL_STATUS_COLLECTION,
        source: SELF,
        map: mapTealStatus,
    },
    {
        collection: TEAL_STATUS_COLLECTION,
        source: SELF,
        map: mapTealStatus,
    },
    {
        collection: TEAL_ALPHA_STATUS_COLLECTION,
        source: SELF,
        map: mapTealStatus,
    },
    {
        collection: ROCKSKY_STATUS_COLLECTION,
        source: SELF,
        map: mapRockyStatus,
    },
    {
        collection: ATRADIO_STATUS_COLLECTION,
        source: SELF,
        map: mapAtradioStatus,
    },
    {
        collection: ATRADIO_STATUS_COLLECTION,
        source: SELF,
        map: mapAtradioStatus,
    },
    {
        collection: GAMES_STATUS_COLLECTION,
        source: SELF,
        map: mapGamesStatus,
    },
];

export function mapColibriActivity(record: unknown, nowMs: number) : social.colibri.beta.presence.activity.Main | null {
    const parsed = social.colibri.beta.presence.activity.$safeParse(toLexForm(record));
    if (!parsed.success) return null;
    const activity = parsed.value;

    // Ensure that activities have valid times
    const expiresAt = Date.parse(activity.expiresAt);
    if (expiresAt <= nowMs) return null;
    if (expiresAt > nowMs + PRESENCE_MAX_WINDOW_MS + CLOCK_SLACK_MS) return null;

    if(activity.service){
        activity.service.link = httpUrl(activity.service.link) ? activity.service.link : undefined
    }

    return {
        ...activity,
        link: httpUrl(activity.link) ? activity.link : undefined
    };
}

// TODO: Implement
export function mapTealStatus(record: unknown, nowMs: number) : social.colibri.beta.presence.activity.Main | null {
    return null
}

// TODO: Implement
export function mapRockyStatus(record: unknown, nowMs: number) : social.colibri.beta.presence.activity.Main | null {
    return null
}

// TODO: Implement
export function mapAtradioStatus(record: unknown, nowMs: number) : social.colibri.beta.presence.activity.Main | null {
    return null
}

// TODO: Implement
export function mapGamesStatus(record: unknown, nowMs: number) : social.colibri.beta.presence.activity.Main | null {
    return null
}

export function mapToLegacyActivityRow(activity: ActivityView ): social.colibri.beta.actor.defs.Activity | null {

    const kind = readPresenceActivityType(activity.details?.$type);
    if(kind == null) return null;

    return {
        kind,
        title: activity.title,
        subtitle: activity.summary,
        detail: undefined,
        imageUri: activity.imageUri,
        linkUri: activity.link,
        startedAt: activity.progress?.startedAt,
        endsAt: activity.expiresAt,
        source: activity.service?.name ?? activity.key
    }

}

function readPresenceActivityType(
    type: string | undefined,
): ActivityKind | null {
    switch (type) {
        case social.colibri.beta.presence.activity.playing.$type:
            return "playing";
        case social.colibri.beta.presence.activity.listening.$type:
            return "listening";
        case social.colibri.beta.presence.activity.streaming.$type:
            return "streaming";
        case social.colibri.beta.presence.activity.watching.$type:
            return "watching";
        default:
            return null;
    }
}

const byCollection = new Map(MAPPABLE_ACTIVITIES.map((provider) => [provider.collection, provider]));
export const getActivityMapper = (collection: string): ActivityMapper | undefined => {
    return byCollection.get(collection);
}