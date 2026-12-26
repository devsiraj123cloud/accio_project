# Krikbuzz Live — Architecture

## Overview

Krikbuzz Live is a real-time cricket application. The Next.js client communicates with an Express API for authentication, match data, predictions, chat, and match questions. A WebSocket connection delivers live match events and supports replay after reconnect.

## Components

- Web client: Next.js 15 and React 19. Reads API data and subscribes to the match WebSocket.
- HTTP API: Node.js and Express. Validates requests, applies authentication/rate limits, and coordinates application services.
- Persistence: MongoDB through Mongoose. Stores users, matches, deliveries, predictions, and chat messages.
- Realtime: Native WebSocket server (ws). Events are sequenced so clients can request missed deliveries after reconnect.
- Cross-instance fanout: Redis Pub/Sub through ioredis. Each backend instance broadcasts local events and publishes them for other instances; origin tagging prevents an instance from re-broadcasting its own event.
- AI services: Gemini generates batched ball commentary and innings summaries, and moderates chat. Groq powers Ask the Match. Commentary and summary fallbacks are derived from recorded match facts; chat fails closed if AI moderation is unavailable.

## Main data flow

1. A delivery is submitted through the match service.
2. The backend persists the ball and updates the match state/sequence.
3. The event is broadcast to local WebSocket clients and published through Redis for clients connected to other instances.
4. Commentary is queued in batches and generated from recorded delivery facts. The resulting commentary is persisted and broadcast.
5. At the end of an innings, the backend calculates statistics from stored balls, asks Gemini for a short grounded summary, and stores/broadcasts the summary with exactly three deterministic highlights.
6. Predictions are accepted only before the relevant over locks and are scored when the over completes.
7. Chat messages are rate-limited and moderated before persistence and broadcast.
8. Ask the Match computes facts from recorded balls and validates the AI answer against those facts; deterministic answers are used when AI output is unavailable or fails validation.

## Reliability and safety

- WebSocket clients reconnect with their last processed sequence and request missed events.
- Redis carries events between backend instances; local broadcasts do not depend on Redis round trips.
- AI calls have timeouts and deterministic fallbacks where appropriate.
- Chat moderation fails closed when the moderation provider is unavailable or returns an invalid verdict.
- Public signup assigns the fan role; administrative credentials are configured outside source control.
- Secrets are supplied through environment variables and must not be committed.

## Trade-offs and next steps

- Redis Pub/Sub is lightweight but not a durable event log; MongoDB remains the source of truth for replay.
- In-memory rate limits are per backend instance; production multi-instance deployments should use a shared rate-limit store.
- Free hosting tiers may sleep or impose resource limits, affecting cold starts and realtime latency.
- Further work: shared distributed rate limiting, observability/metrics, broader integration tests, and load testing with multiple deployed instances.
