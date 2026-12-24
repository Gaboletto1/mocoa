// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Verificación de una aserción WebAuthn (passkey) con el precompile P-256 (RIP-7212, 0x100).
/// signature = abi.encode(Assertion(authData, clientDataJSON, challengeIndex, typeIndex, r, s))
library WebAuthnLib {
    address internal constant P256_VERIFY = address(0x100);
    bytes1 internal constant FLAG_UP = 0x01; // user present
    bytes1 internal constant FLAG_UV = 0x04; // user verified (biometría/PIN)

    struct Assertion { bytes authData; string cdj; uint256 chIdx; uint256 tyIdx; uint256 r; uint256 s; }

    function verify(bytes32 challenge, bytes calldata signature, uint256 qx, uint256 qy) internal view returns (bool) {
        Assertion memory a = abi.decode(signature, (Assertion));
        if (!_clientOk(a, challenge)) return false;
        bytes32 h = sha256(abi.encodePacked(a.authData, sha256(bytes(a.cdj))));
        (bool ok, bytes memory res) = P256_VERIFY.staticcall(abi.encode(h, a.r, a.s, qx, qy));
        return ok && res.length == 32 && abi.decode(res, (uint256)) == 1;
    }

    function _clientOk(Assertion memory a, bytes32 challenge) private pure returns (bool) {
        if (a.authData.length < 37) return false;
        if ((a.authData[32] & FLAG_UP) == 0 || (a.authData[32] & FLAG_UV) == 0) return false;
        bytes memory c = bytes(a.cdj);
        if (!_at(c, a.tyIdx, '"type":"webauthn.get"')) return false;
        return _at(c, a.chIdx, abi.encodePacked('"challenge":"', _b64url(challenge), '"'));
    }

    function _at(bytes memory data, uint256 idx, bytes memory needle) private pure returns (bool) {
        if (idx + needle.length > data.length) return false;
        for (uint256 i = 0; i < needle.length; i++) if (data[idx + i] != needle[i]) return false;
        return true;
    }

    function _b64url(bytes32 v) private pure returns (bytes memory out) {
        bytes memory T = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        out = new bytes(43);
        bytes memory b = abi.encodePacked(v);
        uint256 o;
        for (uint256 i = 0; i < 30; i += 3) {
            uint256 n = (uint256(uint8(b[i])) << 16) | (uint256(uint8(b[i + 1])) << 8) | uint256(uint8(b[i + 2]));
            out[o++] = T[(n >> 18) & 63]; out[o++] = T[(n >> 12) & 63];
            out[o++] = T[(n >> 6) & 63];  out[o++] = T[n & 63];
        }
        uint256 m = (uint256(uint8(b[30])) << 16) | (uint256(uint8(b[31])) << 8);
        out[o++] = T[(m >> 18) & 63]; out[o++] = T[(m >> 12) & 63]; out[o++] = T[(m >> 6) & 63];
    }
}
