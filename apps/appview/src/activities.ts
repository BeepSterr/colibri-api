import type {AppContext} from "./context.js";
import {getActivityMapper} from "./activities-mapper.js";
import {sharesActivity} from "./activity.js";
import {and, eq} from "drizzle-orm";
import {blobCid, COLLECTIONS} from "@colibri-social/lexicons";
import {httpUrl} from "./activity-providers.js";
import {isValidNsid} from "@atproto/syntax";
import {presenceOf} from "./presence.js";
import {announceToCommunities, presenceEvent} from "./announce.js";
import {loadActorActivities} from "./views/activities.js";

const queues = new Map<string, Promise<void>>();
const enqueue = (did: string, work: () => Promise<void>): Promise<void> => {
    const previous = queues.get(did) ?? Promise.resolve();
    const next = previous.then(work);
    const settled = next.catch(() => undefined);

    queues.set(did, settled);

    void settled.then(() => {
        if (queues.get(did) === settled) queues.delete(did);
    });

    return next;
};

export const saveActivityRecord = (ctx: AppContext, did: string, collection: string, rkey: string, record: unknown): Promise<void> =>{

    return enqueue(did, async () => {
        const mapper = getActivityMapper(collection)
        if (!mapper) return;

        if(collection === COLLECTIONS.presenceActivity && !isValidNsid(rkey)){
            return
        }

        if (!(await sharesActivity(ctx, did))) return;

        const activity = mapper.map(record, Date.now());
        if(!activity){
            if(await removeRecord(ctx, did, collection, rkey)){
                await announceActivities(ctx, did);
            }
            return;
        }


        const partySessionId = activity.party?.session || null;

        let resolvedImageUri: string | undefined = httpUrl(activity.imageUri) ? activity.imageUri : undefined;
        if(!resolvedImageUri && activity.image){
            const cid = blobCid(activity.image);
            const pds = (await ctx.identity.resolveDid(did).catch(() => null))?.pds;
            if(cid && pds){
                resolvedImageUri = `${pds}/xrpc/com.atproto.sync.getBlob?did=${did}&cid=${cid}`;
            }
        }

        const row = {
            did,
            collection,
            key: rkey,
            partySessionId,
            activity: {
                ...activity,
                imageUri: resolvedImageUri
            },
            expiresAt: new Date(activity.expiresAt).toISOString()
        }

        await ctx.database.db
            .insert(ctx.database.tables.actorActivities)
            .values(row)
            .onConflictDoUpdate({
                target: [
                    ctx.database.tables.actorActivities.did,
                    ctx.database.tables.actorActivities.collection,
                    ctx.database.tables.actorActivities.key
                ],
                set: row,
            });

        await announceActivities(ctx, did);

    });

}

export const clearActivityRecord = (ctx: AppContext, did: string, collection: string, rkey: string): Promise<void>  => {
    return enqueue(did, async () => {
        if(await removeRecord(ctx, did, collection, rkey)){
            await announceActivities(ctx, did);
        }
    });
}

const removeRecord = async (ctx: AppContext, did: string, collection: string, rkey: string): Promise<boolean> => {
    const { db, tables } = ctx.database;
    const removed = await db.delete(tables.actorActivities).where(
        and(
            eq(tables.actorActivities.did,did),
            eq(tables.actorActivities.collection,collection),
            eq(tables.actorActivities.key,rkey)
        )
    ).returning();
    return removed.length > 0;
}

export const announceActivities = async (ctx: AppContext, did: string): Promise<void> => {
    const [presence] = await ctx.database.db
        .select()
        .from(ctx.database.tables.userPresence)
        .where(eq(ctx.database.tables.userPresence.did, did))
        .limit(1);

    const activities = await loadActorActivities(ctx, did);
    const view = presenceOf(
        presence ?? {
            derivedState: "offline",
            requestedState: null,
            statusText: null,
            statusEmoji: null,
            statusCustomEmoji: null,
            statusExpiresAt: null,
            statusShowWhileOffline: false,
        },
        activities,
    );

    await announceToCommunities(ctx, did, presenceEvent(did, view));

};