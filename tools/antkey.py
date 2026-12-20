#!/usr/bin/env python3
"""Prints an ant key good for one hour, for our own scripts and tests.
Signed with ~/.tokens/ACCESS_SECRET, the same secret the gates check."""
import base64, hashlib, hmac, pathlib, time

def b36(n):
    d = "0123456789abcdefghijklmnopqrstuvwxyz"; s = ""
    while n: n, r = divmod(n, 36); s = d[r] + s
    return s or "0"

secret = (pathlib.Path.home() / ".tokens" / "ACCESS_SECRET").read_text().strip()
body = "ak1." + b36(int(time.time()) + 3600)
mac = base64.urlsafe_b64encode(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()).decode().rstrip("=")[:22]
print(body + "." + mac)
