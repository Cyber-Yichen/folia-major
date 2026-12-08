const crypto = require('crypto');

// electron/secretCompare.cjs
// Constant-time checks for the local Stage, OBS, and lyrics tokens, and the
// header or cookie a client used to present one. Query strings stay a fallback
// where a browser WebSocket or EventSource cannot set Authorization.

function secretsEqual(left, right) {
    if (typeof left !== 'string' || typeof right !== 'string') {
        return false;
    }

    const given = Buffer.from(left);
    const expected = Buffer.from(right);
    // timingSafeEqual throws when the lengths differ. Compare the expected buffer
    // with itself first so that path still does a comparison, then reject.
    if (given.length !== expected.length) {
        crypto.timingSafeEqual(expected, expected);
        return false;
    }

    return crypto.timingSafeEqual(given, expected);
}

function bearerFromAuthorization(header) {
    if (typeof header !== 'string') {
        return null;
    }

    const match = /^Bearer\s+(\S+)\s*$/i.exec(header.trim());
    return match ? match[1] : null;
}

function cookieValue(header, name) {
    if (typeof header !== 'string' || typeof name !== 'string' || !name) {
        return null;
    }

    for (const part of header.split(';')) {
        const separator = part.indexOf('=');
        if (separator === -1) {
            continue;
        }
        if (part.slice(0, separator).trim() !== name) {
            continue;
        }
        try {
            return decodeURIComponent(part.slice(separator + 1).trim());
        } catch {
            return null;
        }
    }

    return null;
}

// Loopback HTTP cannot use the Secure flag. SameSite=Strict keeps the cookie on this origin.
function httpOnlyCookie(name, value) {
    return `${name}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/`;
}

module.exports = {
    secretsEqual,
    bearerFromAuthorization,
    cookieValue,
    httpOnlyCookie,
};
