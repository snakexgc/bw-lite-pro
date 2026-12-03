use ssh_key::{Algorithm, Error, HashAlg, LineEnding, PrivateKey};

#[unsafe(no_mangle)]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    let mut buffer = vec![0u8; length].into_boxed_slice();
    let base = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    base
}

/// # Safety
/// All spans must be disjoint allocations from this Wasm instance. The output
/// span is eight bytes (a wasm32 pointer and length).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn parse(
    input: *mut u8,
    length: usize,
    password: *mut u8,
    size: usize,
    output: *mut usize,
) -> i32 {
    // All pointers are allocations in this fresh single-use Wasm instance.
    let pem = unsafe { std::slice::from_raw_parts_mut(input, length) };
    let pass = unsafe { std::slice::from_raw_parts_mut(password, size) };
    let key = match PrivateKey::from_openssh(&*pem) {
        Ok(key) => key,
        Err(Error::AlgorithmUnknown | Error::AlgorithmUnsupported { .. }) => return 3,
        Err(_) => return 4,
    };
    pem.fill(0);
    if !matches!(
        key.algorithm(),
        Algorithm::Ed25519 | Algorithm::Rsa { .. } | Algorithm::Ecdsa { .. }
    ) {
        return 3;
    }
    let key = if key.is_encrypted() {
        if pass.is_empty() {
            return 1;
        }
        match key.decrypt(&*pass) {
            Ok(key) => key,
            Err(_) => return 2,
        }
    } else {
        key
    };
    pass.fill(0);
    let Ok(private) = key.to_openssh(LineEnding::LF) else {
        return 4;
    };
    let Ok(public) = key.public_key().to_openssh() else {
        return 4;
    };
    let bytes = format!(
        "{}\n{}\n{}",
        public,
        key.fingerprint(HashAlg::Sha256),
        private.as_str()
    )
    .into_bytes()
    .into_boxed_slice();
    unsafe {
        output.write_unaligned(bytes.as_ptr() as usize);
        output.add(1).write_unaligned(bytes.len());
    }
    std::mem::forget(bytes);
    0
}
