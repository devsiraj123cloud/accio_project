import mongoose from 'mongoose';

const scoreSnapshotSchema = new mongoose.Schema(
  {
    innings: { type: Number, default: 1 },
    runs: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
    legalBalls: { type: Number, default: 0 },
    overs: { type: String, default: '0.0' },
    runRate: { type: Number, default: 0 },
    target: { type: Number, default: null },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
    },
    teams: {
      home: { type: String, required: true },
      away: { type: String, required: true },
    },
    maxOvers: {
      type: Number,
      default: 5,
    },
    status: {
      type: String,
      enum: ['live', 'completed'],
      default: 'live',
    },
    innings: {
      type: Number,
      default: 1,
    },
    lastSeq: {
      type: Number,
      default: 0,
    },
    loopCount: {
      type: Number,
      default: 1,
    },
    battingTeam: {
      type: String,
      required: true,
    },
    bowlingTeam: {
      type: String,
      required: true,
    },
    score: {
      type: scoreSnapshotSchema,
      default: () => ({}),
    },
    inningsHistory: [
      {
        loop: Number,
        innings: Number,
        battingTeam: String,
        bowlingTeam: String,
        runs: Number,
        wickets: Number,
        legalBalls: Number,
        overs: String,
        runRate: Number,
        summary: String,
        highlights: [String],
      },
    ],
  },
  { timestamps: true }
);

export const Match = mongoose.models.Match || mongoose.model('Match', matchSchema);
