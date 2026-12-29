
(function() {
  function mod(a, n) {
    return ((a % n) + n) % n;
  }

  function gcd(a, b) {
    while (b !== 0n) {
      [a, b] = [b, a % b];
    }
    return a;
  }

  function lcm(a, b) {
    return (a * b) / gcd(a, b);
  }

  function modInv(a, n) {
    let [oldR, r] = [a, n];
    let [oldS, s] = [1n, 0n];
    let [oldT, t] = [0n, 1n];

    while (r !== 0n) {
      const q = oldR / r;
      [oldR, r] = [r, oldR - q * r];
      [oldS, s] = [s, oldS - q * s];
      [oldT, t] = [t, oldT - q * t];
    }

    if (oldR !== 1n) {
      throw new Error("Modular inverse does not exist");
    }
    return mod(oldS, n);
  }

  function modPow(base, exp, modu) {
    let result = 1n;
    base = mod(base, modu);
    while (exp > 0n) {
      if (exp % 2n === 1n) {
        result = mod(result * base, modu);
      }
      exp = exp / 2n;
      base = mod(base * base, modu);
    }
    return result;
  }

  function lFunction(u, n) {
    return (u - 1n) / n;
  }

  function encrypt(pk, m) {
    const n = BigInt(pk.n);
    const g = BigInt(pk.g);
    const mBig = BigInt(m);
    let r;
    
    const nBits = n.toString(2).length;
    do {
      let randBits = '1';
      for (let i = 1; i < nBits; i++) {
        randBits += Math.random() < 0.5 ? '0' : '1';
      }
      r = BigInt('0b' + randBits);
    } while (r < 2n || r >= n - 1n || gcd(r, n) !== 1n);

    const nSq = n * n;
    const gm = modPow(g, mBig, nSq);
    const rn = modPow(r, n, nSq);
    const c = mod(gm * rn, nSq);
    return c.toString();
  }

  function decrypt(sk, c) {
    const pk = sk.public_key;
    const n = BigInt(pk.n);
    const lambda = BigInt(sk.lambda) || lcm(BigInt(sk.p) - 1n, BigInt(sk.q) - 1n);
    const mu = BigInt(sk.mu) || modInv(lFunction(modPow(BigInt(pk.g), lambda, n * n), n), n);
    const cBig = BigInt(c);
    const nSq = n * n;
    const cLambda = modPow(cBig, lambda, nSq);
    const l = lFunction(cLambda, n);
    const m = mod(l * mu, n);
    return m.toString();
  }

  function add(pk, c1, c2) {
    const n = BigInt(pk.n);
    const nSq = n * n;
    const c1Big = BigInt(c1);
    const c2Big = BigInt(c2);
    const sum = mod(c1Big * c2Big, nSq);
    return sum.toString();
  }

  function hexStringToArray(hexStr) {
    const bytes = new Uint8Array(hexStr.length / 2);
    for (let i = 0; i < hexStr.length; i += 2) {
      bytes[i / 2] = parseInt(hexStr.substr(i, 2), 16);
    }
    return bytes;
  }

  async function hmacSha256Hex(keyHexStr, msg) {
    const keyBytes = hexStringToArray(keyHexStr);
    const msgBytes = new TextEncoder().encode(msg);
    
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    
    const signature = await crypto.subtle.sign('HMAC', cryptoKey, msgBytes);
    const hashArray = Array.from(new Uint8Array(signature));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex;
  }

  window.Paillier = {
    encrypt,
    decrypt,
    add,
    hmacSha256Hex
  };
})();
