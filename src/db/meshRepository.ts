import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { auditSnapshots, savedRoutes, tunnelConfigs, users } from './schema.ts';

export async function listSavedRoutesForUid(uid: string) {
  try {
    return await db
      .select({
        id: savedRoutes.id,
        uri: savedRoutes.uri,
        title: savedRoutes.title,
        scheme: savedRoutes.scheme,
        preferredTransport: savedRoutes.preferredTransport,
        createdAt: savedRoutes.createdAt,
      })
      .from(savedRoutes)
      .innerJoin(users, eq(savedRoutes.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(savedRoutes.createdAt));
  } catch (error) {
    console.error('Failed to query saved routes:', error);
    throw new Error('Unable to load saved routes.', { cause: error });
  }
}

export async function createSavedRoute(
  userId: number,
  input: { uri: string; title: string; scheme: string; preferredTransport: string }
) {
  try {
    const [created] = await db
      .insert(savedRoutes)
      .values({
        userId,
        uri: input.uri,
        title: input.title,
        scheme: input.scheme,
        preferredTransport: input.preferredTransport,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Failed to insert saved route:', error);
    throw new Error('Unable to save route.', { cause: error });
  }
}

export async function deleteSavedRouteForUid(uid: string, routeId: number) {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) return false;

    const deleted = await db
      .delete(savedRoutes)
      .where(and(eq(savedRoutes.id, routeId), eq(savedRoutes.userId, user.id)))
      .returning({ id: savedRoutes.id });

    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete saved route:', error);
    throw new Error('Unable to remove saved route.', { cause: error });
  }
}

export async function listTunnelConfigsForUid(uid: string) {
  try {
    return await db
      .select({
        id: tunnelConfigs.id,
        name: tunnelConfigs.name,
        tunnelUuid: tunnelConfigs.tunnelUuid,
        hostname: tunnelConfigs.hostname,
        serviceTarget: tunnelConfigs.serviceTarget,
        protocol: tunnelConfigs.protocol,
        edgePop: tunnelConfigs.edgePop,
        accessEnabled: tunnelConfigs.accessEnabled,
        status: tunnelConfigs.status,
        createdAt: tunnelConfigs.createdAt,
        updatedAt: tunnelConfigs.updatedAt,
      })
      .from(tunnelConfigs)
      .innerJoin(users, eq(tunnelConfigs.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(tunnelConfigs.updatedAt));
  } catch (error) {
    console.error('Failed to query Cloudflare tunnel configs:', error);
    throw new Error('Unable to load tunnel configurations.', { cause: error });
  }
}

export async function createTunnelConfig(
  userId: number,
  input: {
    name: string;
    tunnelUuid: string;
    hostname: string;
    serviceTarget: string;
    protocol: string;
    edgePop: string;
    accessEnabled: boolean;
    status: string;
  }
) {
  try {
    const [created] = await db
      .insert(tunnelConfigs)
      .values({
        userId,
        ...input,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Failed to insert Cloudflare tunnel config:', error);
    throw new Error('Unable to save tunnel configuration.', { cause: error });
  }
}

export async function toggleTunnelStatusForUid(uid: string, tunnelId: number, status: string) {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) return null;

    const [updated] = await db
      .update(tunnelConfigs)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(tunnelConfigs.id, tunnelId), eq(tunnelConfigs.userId, user.id)))
      .returning();
    return updated || null;
  } catch (error) {
    console.error('Failed to update Cloudflare tunnel status:', error);
    throw new Error('Unable to update tunnel status.', { cause: error });
  }
}

export async function deleteTunnelConfigForUid(uid: string, tunnelId: number) {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) return false;

    const deleted = await db
      .delete(tunnelConfigs)
      .where(and(eq(tunnelConfigs.id, tunnelId), eq(tunnelConfigs.userId, user.id)))
      .returning({ id: tunnelConfigs.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete Cloudflare tunnel config:', error);
    throw new Error('Unable to delete tunnel configuration.', { cause: error });
  }
}

export async function recordAuditSnapshot(
  userId: number,
  input: {
    targetUri: string;
    primaryAgent: string;
    selectedTransport: string;
    overallScore: number;
  }
) {
  try {
    const [created] = await db
      .insert(auditSnapshots)
      .values({
        userId,
        ...input,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Failed to record audit snapshot:', error);
    throw new Error('Unable to store audit snapshot.', { cause: error });
  }
}

export async function listAuditSnapshotsForUid(uid: string) {
  try {
    return await db
      .select({
        id: auditSnapshots.id,
        targetUri: auditSnapshots.targetUri,
        primaryAgent: auditSnapshots.primaryAgent,
        selectedTransport: auditSnapshots.selectedTransport,
        overallScore: auditSnapshots.overallScore,
        createdAt: auditSnapshots.createdAt,
      })
      .from(auditSnapshots)
      .innerJoin(users, eq(auditSnapshots.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(auditSnapshots.createdAt))
      .limit(25);
  } catch (error) {
    console.error('Failed to list audit snapshots:', error);
    throw new Error('Unable to load audit snapshots.', { cause: error });
  }
}
