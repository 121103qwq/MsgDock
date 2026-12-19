-- All times UTC milliseconds. Message payloads and private material are client ciphertext.
CREATE TABLE users (
 id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL,
 proof TEXT NOT NULL, recovery TEXT NOT NULL, epoch TEXT NOT NULL,
 profile TEXT NOT NULL, master TEXT NOT NULL, mailbox TEXT NOT NULL, rescue TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1, risk TEXT NOT NULL DEFAULT 'balanced', geo INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL, floor_sms INTEGER NOT NULL DEFAULT 0, floor_notice INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE devices (
 id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(id), epoch TEXT NOT NULL,
 info TEXT NOT NULL, token TEXT UNIQUE, active INTEGER NOT NULL, expires INTEGER NOT NULL,
 created INTEGER NOT NULL, clip INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX device_user ON devices(uid,epoch,active);
CREATE INDEX device_expiry ON devices(expires);
CREATE TABLE events (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, epoch TEXT NOT NULL,
 src TEXT NOT NULL, eid TEXT NOT NULL, kind TEXT NOT NULL, archive INTEGER NOT NULL,
 targets TEXT NOT NULL, payload TEXT NOT NULL, fingerprint TEXT NOT NULL, expires INTEGER NOT NULL,
 UNIQUE(uid,src,eid)
);
CREATE INDEX event_feed ON events(uid,epoch,seq);
CREATE INDEX event_expiry ON events(expires);
CREATE TRIGGER retention_floor AFTER DELETE ON events WHEN OLD.archive=1
BEGIN
 UPDATE users SET
 floor_sms=iif(OLD.kind='sms',max(floor_sms,OLD.seq),floor_sms),
 floor_notice=iif(OLD.kind='notice',max(floor_notice,OLD.seq),floor_notice)
 WHERE id=OLD.uid AND epoch=OLD.epoch;
END;
CREATE TABLE logins (
 uid TEXT NOT NULL, network TEXT NOT NULL, platform TEXT NOT NULL, vendor TEXT NOT NULL,
 region TEXT, at INTEGER NOT NULL
);
CREATE INDEX login_recent ON logins(uid,at);
CREATE INDEX login_expiry ON logins(at);
CREATE TABLE challenges (
 id TEXT PRIMARY KEY, purpose TEXT NOT NULL, subject TEXT NOT NULL, answer TEXT NOT NULL,
 data TEXT NOT NULL DEFAULT '', expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX challenge_expiry ON challenges(expires);
CREATE TABLE links (
 id TEXT PRIMARY KEY, scan TEXT NOT NULL, poll TEXT NOT NULL, info TEXT NOT NULL,
 expires INTEGER NOT NULL, uid TEXT, epoch TEXT, approved TEXT, author TEXT, version INTEGER
);
CREATE INDEX link_expiry ON links(expires);
