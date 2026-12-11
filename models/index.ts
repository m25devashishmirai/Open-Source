import mongoose, { Schema } from "mongoose";

const repositorySchema = new Schema(
  {
    githubId: { type: Number, unique: true, required: true, index: true },
    fullName: { type: String, required: true, index: true },
    metadata: { type: Schema.Types.Mixed, required: true },
    updatedFromGithubAt: { type: Date, required: true },
  },
  { timestamps: true },
);

const snapshotSchema = new Schema(
  {
    repositoryId: { type: Number, required: true, index: true },
    capturedAt: { type: Date, required: true, index: true },
    score: { type: Number, default: null },
    analysis: { type: Schema.Types.Mixed, required: true },
    configurationVersion: { type: String, required: true, default: "1" },
  },
  { timestamps: true },
);

const analyticsCacheSchema = new Schema(
  {
    key: { type: String, unique: true, required: true },
    value: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true },
);

const searchHistorySchema = new Schema(
  {
    repository: { type: String, required: true, index: true },
    searchedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true },
);

export const RepositoryModel =
  mongoose.models.Repository ?? mongoose.model("Repository", repositorySchema);
export const RepositorySnapshotModel =
  mongoose.models.RepositorySnapshot ?? mongoose.model("RepositorySnapshot", snapshotSchema);
export const AnalyticsCacheModel =
  mongoose.models.AnalyticsCache ?? mongoose.model("AnalyticsCache", analyticsCacheSchema);
export const SearchHistoryModel =
  mongoose.models.SearchHistory ?? mongoose.model("SearchHistory", searchHistorySchema);
