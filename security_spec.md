# GRAVYX Online Friends System — Security Specification (Phase 0)

## 1. Data Invariants

1. **Identity Integrity**: A player can only create or update `/players/{uid}` and `/players/{uid}/recentPlayers/{peerUid}` where `uid == request.auth.uid`, and `/playerDirectory/{playerId}` where `uid == request.auth.uid`.
2. **Atomic Profile + Directory Registration**: Creating `/players/{uid}` requires `/playerDirectory/{playerId}` to exist in the same atomic batch (`existsAfter`), and vice versa. Neither `uid` nor `playerId` can be reassigned after creation.
3. **No Bulk Scraping / No PII**: `allow list` is `false` on `/players` and `/playerDirectory`. No email addresses or PII are stored in Firestore profiles or directory entries.
4. **Mutual Friendship Prerequisite**: A `/friendships/{pairId}` document can ONLY be created when a pending `/friendRequests/{pairId}` addressed to `request.auth.uid` exists and is atomically deleted in the same batch (`!existsAfter`). Self-friending (`fromUid == toUid`) is forbidden.
5. **Friend-Only Room Invitations**: A `/gameInvites/{inviteId}` document can ONLY be created when `/friendships/{pairId}` exists between `fromUid` and `toUid`. Once `status` transitions out of `'pending'` (`'accepted'`, `'declined'`, or `'cancelled'`), it is terminal and cannot be modified again.
6. **Temporal Integrity & Strict Allowlists**: All `createdAt`, `updatedAt`, and `lastPlayedAt` fields must equal `request.time`. Every write enforces strict `keys().hasAll(...)` / `keys().hasOnly(...)` or `affectedKeys().hasOnly(...)` checks.

## 2. The "Dirty Dozen" Attack Payloads (Must All Be Denied)

1. **Identity Spoofing on Profile**: Creating `/players/victimUid` with `uid: "victimUid"` while signed in as `attackerUid`.
2. **Directory Hijack**: Updating `/playerDirectory/GRV-ABC123` owned by `victimUid` as `attackerUid`.
3. **Ghost Field / Shadow Write**: Creating `/players/attackerUid` with extra field `isAdmin: true`.
4. **Self-Friend Request**: Creating `/friendRequests/attacker_attacker` with `fromUid == toUid`.
5. **Forced Friendship Without Request**: Creating `/friendships/attacker_victim` directly without a pending `friendRequests` doc addressed to `request.auth.uid`.
6. **Sender Self-Accepting Own Request**: Accepting `/friendRequests/attacker_victim` where `fromUid == attackerUid` and `toUid == victimUid` as `attackerUid`.
7. **Invite Non-Friend**: Creating `/gameInvites/inv1` targeting `strangerUid` when no `/friendships/{pairId}` exists.
8. **Terminal State Re-opening**: Updating `/gameInvites/inv1` from `status: "declined"` back to `"pending"` or `"accepted"`.
9. **Sender Accepting Own Invite**: Updating `/gameInvites/inv1` to `status: "accepted"` when `request.auth.uid == fromUid`.
10. **Client Timestamp Forgery**: Creating `/friendRequests/a_b` with a backdated `createdAt` instead of `request.time`.
11. **Resource Poisoning / Oversized ID**: Creating `/gameInvites/` with a 500-char `inviteId` or 200-char `callsign`.
12. **Directory Scraping**: Running a `list` query against `/playerDirectory` or `/players`.
