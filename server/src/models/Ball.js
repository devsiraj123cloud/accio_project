import mongoose from 'mongoose';

const ballSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      index: true,
    },
    seq: {
      type: Number,
      required: true,
    },
    loop: {
      type: Number,
      default: 1,
    },
    innings: {
      type: Number,
      required: true,
    },
    over: {
      type: Number,
      required: true,
    },
    ballInOver: {
      type: Number,
      required: true,
    },
    displayOver: {
      type: String,
      required: true,
    },
    legal: {
      type: Boolean,
      default: true,
    },
    extraType: {
      type: String,
      enum: ['wide', 'no-ball', null],
      default: null,
    },
    runs: {
      type: Number,
      required: true,
    },
    batsmanRuns: {
      type: Number,
      required: true,
    },
    extras: {
      type: Number,
      default: 0,
    },
    wicket: {
      type: Boolean,
      default: false,
    },
    wicketType: {
      type: String,
      enum: ['bowled', 'caught', 'lbw', 'run-out', null],
      default: null,
    },
    batter: {
      type: String,
      required: true,
    },
    bowler: {
      type: String,
      required: true,
    },
    battingTeam: {
      type: String,
      required: true,
    },
    bowlingTeam: {
      type: String,
      required: true,
    },
    commentary: {
      type: String,
      default: '',
    },
    score: {
      innings: Number,
      runs: Number,
      wickets: Number,
      legalBalls: Number,
      overs: String,
      runRate: Number,
      target: Number,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: false }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, loop: 1, innings: 1, over: 1, seq: 1 });

export const Ball = mongoose.models.Ball || mongoose.model('Ball', ballSchema);
