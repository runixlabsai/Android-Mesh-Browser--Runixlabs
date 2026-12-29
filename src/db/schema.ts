import { relations } from 'drizzle-orm';
import { boolean, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const savedRoutes = pgTable('saved_routes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  uri: text('uri').notNull(),
  title: text('title').notNull(),
  scheme: text('scheme').notNull(),
  preferredTransport: text('preferred_transport').notNull().default('scion_multipath'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tunnelConfigs = pgTable('tunnel_configs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  tunnelUuid: text('tunnel_uuid').notNull(),
  hostname: text('hostname').notNull(),
  serviceTarget: text('service_target').notNull(),
  protocol: text('protocol').notNull().default('quic'),
  edgePop: text('edge_pop').notNull().default('ZRH'),
  accessEnabled: boolean('access_enabled').notNull().default(false),
  status: text('status').notNull().default('configured'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const auditSnapshots = pgTable('audit_snapshots', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  targetUri: text('target_uri').notNull(),
  primaryAgent: text('primary_agent').notNull(),
  selectedTransport: text('selected_transport').notNull(),
  overallScore: integer('overall_score').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  savedRoutes: many(savedRoutes),
  tunnelConfigs: many(tunnelConfigs),
  auditSnapshots: many(auditSnapshots),
}));

export const savedRoutesRelations = relations(savedRoutes, ({ one }) => ({
  owner: one(users, {
    fields: [savedRoutes.userId],
    references: [users.id],
  }),
}));

export const tunnelConfigsRelations = relations(tunnelConfigs, ({ one }) => ({
  owner: one(users, {
    fields: [tunnelConfigs.userId],
    references: [users.id],
  }),
}));

export const auditSnapshotsRelations = relations(auditSnapshots, ({ one }) => ({
  owner: one(users, {
    fields: [auditSnapshots.userId],
    references: [users.id],
  }),
}));
