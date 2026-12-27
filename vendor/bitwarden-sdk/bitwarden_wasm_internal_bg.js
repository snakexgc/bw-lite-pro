/**
 * Client for an account recovery administrator to manage the account recovery of the
 * organization's members.
 */
export class AccountRecoveryAdministratorClient {
    static __wrap(ptr) {
        const obj = Object.create(AccountRecoveryAdministratorClient.prototype);
        obj.__wbg_ptr = ptr;
        AccountRecoveryAdministratorClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        AccountRecoveryAdministratorClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_accountrecoveryadministratorclient_free(ptr, 0);
    }
    /**
     * Makes the master password data that recovers a member's account with a new master password.
     *
     * Recovers the member's current user key from the account recovery details and wraps it with
     * the new master password. The organization key must be in the key store.
     * @param {OrganizationId} organization_id
     * @param {AccountRecoveryMasterPasswordRequest} request
     * @returns {AccountRecoveryMasterPasswordResponse}
     */
    make_account_recovery_master_password(organization_id, request) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.accountrecoveryadministratorclient_make_account_recovery_master_password(retptr, this.__wbg_ptr, addHeapObject(organization_id), addHeapObject(request));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Re-encapsulates the account recovery keys of members who have upgraded to a V2 user key.
     *
     * A membership whose account recovery key or upgrade token is malformed or fails to decrypt
     * is sent to the server without a key. That unenrolls the member from account recovery and
     * drops a key that no longer opens the member's vault.
     *
     * Callers that filter a list of organizations should check
     * `can_administer_account_recovery_keys` first.
     * @param {OrganizationId} organization_id
     * @returns {Promise<void>}
     */
    upgrade_pending_account_recovery_keys(organization_id) {
        const ret = wasm.accountrecoveryadministratorclient_upgrade_pending_account_recovery_keys(this.__wbg_ptr, addHeapObject(organization_id));
        return takeObject(ret);
    }
}
if (Symbol.dispose) AccountRecoveryAdministratorClient.prototype[Symbol.dispose] = AccountRecoveryAdministratorClient.prototype.free;

/**
 * Client for the signed-in member's own enrollment into an organization's account recovery.
 */
export class AccountRecoveryMemberClient {
    static __wrap(ptr) {
        const obj = Object.create(AccountRecoveryMemberClient.prototype);
        obj.__wbg_ptr = ptr;
        AccountRecoveryMemberClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        AccountRecoveryMemberClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_accountrecoverymemberclient_free(ptr, 0);
    }
    /**
     * Enrolls the signed-in member into the organization's account recovery.
     *
     * Encapsulates the member's user key to the organization's public key and posts it, together
     * with the member's verification, to the server. The key store must be unlocked, because the
     * member's user key is the key being shared.
     * @param {OrganizationId} organization_id
     * @param {AccountRecoveryEnrollmentVerification} verification
     * @param {AccountRecoveryEnrollmentTrust} trust
     * @returns {Promise<void>}
     */
    enroll_in_account_recovery(organization_id, verification, trust) {
        const ret = wasm.accountrecoverymemberclient_enroll_in_account_recovery(this.__wbg_ptr, addHeapObject(organization_id), addHeapObject(verification), addHeapObject(trust));
        return takeObject(ret);
    }
    /**
     * Returns the fingerprint phrase of the organization's public key, to show to the member
     * before they enroll into account recovery.
     *
     * The phrase is derived from the public key the server returned and the organization id, so
     * a member who compares it against the phrase the organization publishes detects a swapped
     * key. Pass the confirmed phrase back to [`Self::enroll_in_account_recovery`] through
     * [`AccountRecoveryEnrollmentTrust::ManuallyTrustedFingerprint`].
     * @param {OrganizationId} organization_id
     * @returns {Promise<string>}
     */
    get_organization_public_key_fingerprint(organization_id) {
        const ret = wasm.accountrecoverymemberclient_get_organization_public_key_fingerprint(this.__wbg_ptr, addHeapObject(organization_id));
        return takeObject(ret);
    }
    /**
     * Withdraws the signed-in member from the organization's account recovery.
     *
     * Posts the enrollment request with no reset password key, which clears the key the
     * organization holds. The key store does not need to be unlocked, and the member is not asked
     * to verify, because the request removes the caller's own key rather than sharing one.
     * @param {OrganizationId} organization_id
     * @returns {Promise<void>}
     */
    withdraw_from_account_recovery(organization_id) {
        const ret = wasm.accountrecoverymemberclient_withdraw_from_account_recovery(this.__wbg_ptr, addHeapObject(organization_id));
        return takeObject(ret);
    }
}
if (Symbol.dispose) AccountRecoveryMemberClient.prototype[Symbol.dispose] = AccountRecoveryMemberClient.prototype.free;

/**
 * Wrapper for attachment admin operations. Uses the admin server API endpoints and does
 * not modify local state.
 */
export class AttachmentAdminClient {
    static __wrap(ptr) {
        const obj = Object.create(AttachmentAdminClient.prototype);
        obj.__wbg_ptr = ptr;
        AttachmentAdminClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        AttachmentAdminClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_attachmentadminclient_free(ptr, 0);
    }
    /**
     * Creates a new attachment slot on the server using the admin endpoint.
     * Affects server data only, does not modify local state.
     *
     * The caller must upload the encrypted bytes to [`CreatedAttachment::upload_url`]
     * using the transport in [`CreatedAttachment::file_upload_type`].
     *
     * If a later step fails after slot creation, the SDK best-effort deletes the
     * orphaned slot via the admin endpoint and returns the original error.
     * @param {CipherId} cipher_id
     * @param {CreateAttachmentRequest} request
     * @returns {Promise<CreatedAttachment>}
     */
    create_attachment(cipher_id, request) {
        const ret = wasm.attachmentadminclient_create_attachment(this.__wbg_ptr, addHeapObject(cipher_id), addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Deletes an attachment from a cipher using the admin endpoint.
     * Affects server data only, does not modify local state.
     * @param {CipherId} cipher_id
     * @param {string} attachment_id
     * @returns {Promise<Cipher>}
     */
    delete_attachment(cipher_id, attachment_id) {
        const ptr0 = passStringToWasm0(attachment_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.attachmentadminclient_delete_attachment(this.__wbg_ptr, addHeapObject(cipher_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Fetches the download URL for an attachment from the admin API. The admin client has
     * no local repository to fall back to on 404, so a server-side 404 is surfaced as
     * [`CipherAdminGetAttachmentDownloadUrlError::NotFound`] for the caller to handle.
     * @param {CipherId} cipher_id
     * @param {string} attachment_id
     * @returns {Promise<string>}
     */
    get_attachment_download_url(cipher_id, attachment_id) {
        const ptr0 = passStringToWasm0(attachment_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.attachmentadminclient_get_attachment_download_url(this.__wbg_ptr, addHeapObject(cipher_id), ptr0, len0);
        return takeObject(ret);
    }
}
if (Symbol.dispose) AttachmentAdminClient.prototype[Symbol.dispose] = AttachmentAdminClient.prototype.free;

/**
 * Wrapper for attachment-specific cipher operations.
 */
export class AttachmentsClient {
    static __wrap(ptr) {
        const obj = Object.create(AttachmentsClient.prototype);
        obj.__wbg_ptr = ptr;
        AttachmentsClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        AttachmentsClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_attachmentsclient_free(ptr, 0);
    }
    /**
     * Returns a new client for performing attachment admin operations.
     * Uses the admin server API endpoints and does not modify local state.
     * @returns {AttachmentAdminClient}
     */
    admin() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.attachmentsclient_admin(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return AttachmentAdminClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Creates a new attachment slot on the server and updates local repository
     * state with the merged cipher returned by the server.
     *
     * The caller must upload the encrypted bytes to [`CreatedAttachment::upload_url`]
     * using the transport in [`CreatedAttachment::file_upload_type`].
     *
     * If a later step fails after slot creation, the SDK best-effort deletes the
     * orphaned slot and returns the original error.
     * @param {CipherId} cipher_id
     * @param {CreateAttachmentRequest} request
     * @returns {Promise<CreatedAttachment>}
     */
    create_attachment(cipher_id, request) {
        const ret = wasm.attachmentsclient_create_attachment(this.__wbg_ptr, addHeapObject(cipher_id), addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * @param {Cipher} cipher
     * @param {AttachmentView} attachment
     * @param {Uint8Array | number[]} encrypted_buffer
     * @returns {Uint8Array}
     */
    decrypt_buffer(cipher, attachment, encrypted_buffer) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArray8ToWasm0(encrypted_buffer, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.attachmentsclient_decrypt_buffer(retptr, this.__wbg_ptr, addHeapObject(cipher), addHeapObject(attachment), ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v2 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Decrypts an attachment of a grantor's vault item returned by emergency access
     * `view_vault_items`.
     *
     * Only attachments with an attachment key (v2/v3) are supported. Legacy v1 attachments
     * return [`DecryptEmergencyAccessAttachmentError::LegacyAttachmentUnsupported`]. Use
     * [`AttachmentsClient::decrypt_buffer`] for attachments of the user's own vault.
     * @param {AttachmentView} attachment
     * @param {Uint8Array | number[]} encrypted_buffer
     * @returns {Uint8Array}
     */
    decrypt_emergency_access_buffer(attachment, encrypted_buffer) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArray8ToWasm0(encrypted_buffer, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.attachmentsclient_decrypt_emergency_access_buffer(retptr, this.__wbg_ptr, addHeapObject(attachment), ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v2 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Deletes an attachment from a cipher, and updates the local repository with the new
     * cipher data returned from the API.
     * @param {CipherId} cipher_id
     * @param {string} attachment_id
     * @returns {Promise<Cipher>}
     */
    delete_attachment(cipher_id, attachment_id) {
        const ptr0 = passStringToWasm0(attachment_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.attachmentsclient_delete_attachment(this.__wbg_ptr, addHeapObject(cipher_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Returns the attachment download URL.
     *
     * With `emergency_access_id`, uses the emergency-access endpoint and never falls back.
     * Otherwise uses the cipher endpoint and falls back to the local repository on 404.
     * @param {CipherId} cipher_id
     * @param {string} attachment_id
     * @param {string | null} [emergency_access_id]
     * @returns {Promise<string>}
     */
    get_attachment_download_url(cipher_id, attachment_id, emergency_access_id) {
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passStringToWasm0(attachment_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = isLikeNone(emergency_access_id) ? 0 : passStringToWasm0(emergency_access_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.attachmentsclient_get_attachment_download_url(this.__wbg_ptr, addHeapObject(cipher_id), ptr0, len0, ptr1, len1);
        return takeObject(ret);
    }
    /**
     * Returns a renewed upload URL for an attachment.
     * Does not modify the attachment slot.
     * @param {CipherId} cipher_id
     * @param {string} attachment_id
     * @returns {Promise<string>}
     */
    renew_file_upload_url(cipher_id, attachment_id) {
        const ptr0 = passStringToWasm0(attachment_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.attachmentsclient_renew_file_upload_url(this.__wbg_ptr, addHeapObject(cipher_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Upgrades a legacy v1 attachment to `CipherKey(AttachmentKey(Contents))`.
     *
     * Downloads and re-encrypts the attachment, creates a new slot, uploads the
     * new bytes, then deletes the old attachment. If the upload fails, it tries
     * to delete the new slot before returning the error. Returns the decrypted
     * cipher view.
     * @param {CipherId} cipher_id
     * @param {string} attachment_id
     * @returns {Promise<CipherView>}
     */
    upgrade_attachment(cipher_id, attachment_id) {
        const ptr0 = passStringToWasm0(attachment_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.attachmentsclient_upgrade_attachment(this.__wbg_ptr, addHeapObject(cipher_id), ptr0, len0);
        return takeObject(ret);
    }
}
if (Symbol.dispose) AttachmentsClient.prototype[Symbol.dispose] = AttachmentsClient.prototype.free;

/**
 * Subclient containing auth functionality.
 */
export class AuthClient {
    static __wrap(ptr) {
        const obj = Object.create(AuthClient.prototype);
        obj.__wbg_ptr = ptr;
        AuthClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        AuthClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_authclient_free(ptr, 0);
    }
    /**
     * Client for login functionality
     * @returns {LoginClient}
     */
    login() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.authclient_login(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return LoginClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Generates the key pair, fingerprint phrase and access code for a new auth request.
     *
     * The caller posts the public key to the server and keeps the private key to open the user
     * key an approver shares back.
     * @param {string} email
     * @returns {Promise<AuthRequestResponse>}
     */
    new_auth_request(email) {
        const ptr0 = passStringToWasm0(email, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.authclient_new_auth_request(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Client for initializing user account cryptography and unlock methods after JIT provisioning
     * @returns {RegistrationClient}
     */
    registration() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.authclient_registration(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return RegistrationClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Client for send access functionality
     * @returns {SendAccessClient}
     */
    send_access() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.authclient_send_access(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return SendAccessClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) AuthClient.prototype[Symbol.dispose] = AuthClient.prototype.free;

/**
 * Indicates the authentication strategy to use when accessing a Send
 * @enum {0 | 1 | 2}
 */
export const AuthType = Object.freeze({
    /**
     * Email-based OTP authentication
     */
    Email: 0, "0": "Email",
    /**
     * Password-based authentication
     */
    Password: 1, "1": "Password",
    /**
     * No authentication required
     */
    None: 2, "2": "None",
});

/**
 * The current biometric capability state for a specific user on this client.
 * @enum {0 | 1 | 2 | 3}
 */
export const BiometricsStatus = Object.freeze({
    /**
     * Biometrics is available and can be used immediately.
     */
    Available: 0, "0": "Available",
    /**
     * Biometrics is supported, but user interaction is required before unlock can proceed.
     */
    UnlockNeeded: 1, "1": "UnlockNeeded",
    /**
     * Biometrics hardware or platform support is unavailable.
     */
    HardwareUnavailable: 2, "2": "HardwareUnavailable",
    /**
     * Biometrics is supported but not enabled for this user.
     */
    NotEnabled: 3, "3": "NotEnabled",
});

/**
 * @enum {300 | 301 | 302 | 303 | 304 | 305}
 */
export const CardLinkedIdType = Object.freeze({
    CardholderName: 300, "300": "CardholderName",
    ExpMonth: 301, "301": "ExpMonth",
    ExpYear: 302, "302": "ExpYear",
    Code: 303, "303": "Code",
    Brand: 304, "304": "Brand",
    Number: 305, "305": "Number",
});

/**
 * Client for performing admin operations on ciphers. Unlike the regular CiphersClient,
 * this client uses the admin server API endpoints, and does not modify local state.
 */
export class CipherAdminClient {
    static __wrap(ptr) {
        const obj = Object.create(CipherAdminClient.prototype);
        obj.__wbg_ptr = ptr;
        CipherAdminClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CipherAdminClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_cipheradminclient_free(ptr, 0);
    }
    /**
     * Creates a new [Cipher] for an organization, using the admin server endpoints.
     * Creates the Cipher on the server only, does not store it to local state.
     * @param {CipherCreateRequest} request
     * @returns {Promise<CipherView>}
     */
    create(request) {
        const ret = wasm.cipheradminclient_create(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Deletes the Cipher with the matching CipherId from the server, using the admin endpoint.
     * Affects server data only, does not modify local state.
     * @param {CipherId} cipher_id
     * @returns {Promise<void>}
     */
    delete(cipher_id) {
        const ret = wasm.cipheradminclient_delete(this.__wbg_ptr, addHeapObject(cipher_id));
        return takeObject(ret);
    }
    /**
     * Deletes all Cipher objects with a matching CipherId from the server, using the admin
     * endpoint. Affects server data only, does not modify local state.
     * @param {CipherId[]} cipher_ids
     * @param {OrganizationId} organization_id
     * @returns {Promise<void>}
     */
    delete_many(cipher_ids, organization_id) {
        const ptr0 = passArrayJsValueToWasm0(cipher_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.cipheradminclient_delete_many(this.__wbg_ptr, ptr0, len0, addHeapObject(organization_id));
        return takeObject(ret);
    }
    /**
     * Edit an existing [Cipher] and save it to the server.
     * @param {CipherEditRequest} request
     * @param {CipherView} original_cipher_view
     * @returns {Promise<CipherView>}
     */
    edit(request, original_cipher_view) {
        const ret = wasm.cipheradminclient_edit(this.__wbg_ptr, addHeapObject(request), addHeapObject(original_cipher_view));
        return takeObject(ret);
    }
    /**
     * Fetches and decrypts all ciphers assigned to the current user for an organization.
     * @param {OrganizationId} org_id
     * @returns {Promise<ListOrganizationCiphersResult>}
     */
    list_assigned_org_ciphers(org_id) {
        const ret = wasm.cipheradminclient_list_assigned_org_ciphers(this.__wbg_ptr, addHeapObject(org_id));
        return takeObject(ret);
    }
    /**
     * Get all ciphers for an organization.
     * @param {OrganizationId} org_id
     * @param {boolean} include_member_items
     * @returns {Promise<ListOrganizationCiphersResult>}
     */
    list_org_ciphers(org_id, include_member_items) {
        const val1 = +include_member_items;
        const ret = wasm.cipheradminclient_list_org_ciphers(this.__wbg_ptr, addHeapObject(org_id), val1);
        return takeObject(ret);
    }
    /**
     * Fetches all Login ciphers for an organization and decrypts them to full [crate::CipherView].
     * @param {OrganizationId} org_id
     * @returns {Promise<DecryptCipherResult>}
     */
    list_org_login_ciphers(org_id) {
        const ret = wasm.cipheradminclient_list_org_login_ciphers(this.__wbg_ptr, addHeapObject(org_id));
        return takeObject(ret);
    }
    /**
     * Restores a soft-deleted cipher on the server, using the admin endpoint.
     * @param {CipherId} cipher_id
     * @returns {Promise<CipherView>}
     */
    restore(cipher_id) {
        const ret = wasm.cipheradminclient_restore(this.__wbg_ptr, addHeapObject(cipher_id));
        return takeObject(ret);
    }
    /**
     * Restores multiple soft-deleted ciphers on the server.
     * @param {CipherId[]} cipher_ids
     * @param {OrganizationId} org_id
     * @returns {Promise<DecryptCipherListResult>}
     */
    restore_many(cipher_ids, org_id) {
        const ptr0 = passArrayJsValueToWasm0(cipher_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.cipheradminclient_restore_many(this.__wbg_ptr, ptr0, len0, addHeapObject(org_id));
        return takeObject(ret);
    }
    /**
     * Soft-deletes the Cipher with the matching CipherId from the server, using the admin
     * endpoint. Affects server data only, does not modify local state.
     * @param {CipherId} cipher_id
     * @returns {Promise<void>}
     */
    soft_delete(cipher_id) {
        const ret = wasm.cipheradminclient_soft_delete(this.__wbg_ptr, addHeapObject(cipher_id));
        return takeObject(ret);
    }
    /**
     * Soft-deletes all Cipher objects for the given CipherIds from the server, using the admin
     * endpoint. Affects server data only, does not modify local state.
     * @param {CipherId[]} cipher_ids
     * @param {OrganizationId} organization_id
     * @returns {Promise<void>}
     */
    soft_delete_many(cipher_ids, organization_id) {
        const ptr0 = passArrayJsValueToWasm0(cipher_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.cipheradminclient_soft_delete_many(this.__wbg_ptr, ptr0, len0, addHeapObject(organization_id));
        return takeObject(ret);
    }
    /**
     * Adds the cipher matched by [CipherId] to any number of collections on the server.
     * @param {CipherId} cipher_id
     * @param {CollectionId[]} collection_ids
     * @returns {Promise<CipherView>}
     */
    update_collection(cipher_id, collection_ids) {
        const ptr0 = passArrayJsValueToWasm0(collection_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.cipheradminclient_update_collection(this.__wbg_ptr, addHeapObject(cipher_id), ptr0, len0);
        return takeObject(ret);
    }
}
if (Symbol.dispose) CipherAdminClient.prototype[Symbol.dispose] = CipherAdminClient.prototype.free;

/**
 * @enum {0 | 1}
 */
export const CipherRepromptType = Object.freeze({
    None: 0, "0": "None",
    Password: 1, "1": "Password",
});

/**
 * Client for evaluating credential risk for login ciphers.
 */
export class CipherRiskClient {
    static __wrap(ptr) {
        const obj = Object.create(CipherRiskClient.prototype);
        obj.__wbg_ptr = ptr;
        CipherRiskClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CipherRiskClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_cipherriskclient_free(ptr, 0);
    }
    /**
     * Evaluate security risks for multiple login ciphers concurrently.
     *
     * For each cipher:
     * 1. Calculates password strength (0-4) using zxcvbn with cipher-specific context
     * 2. Optionally checks if the password has been exposed via Have I Been Pwned API
     * 3. Counts how many times the password is reused in the provided `password_map`
     *
     * Returns a vector of `CipherRisk` results, one for each input cipher.
     *
     * ## HIBP Check Results (`exposed_result` field)
     *
     * The `exposed_result` field uses the `ExposedPasswordResult` enum with three possible states:
     * - `NotChecked`: Password exposure check was not performed because:
     *   - `check_exposed` option was `false`, or
     *   - Password was empty
     * - `Found(n)`: Successfully checked via HIBP API, password appears in `n` data breaches
     * - `Error(msg)`: HIBP API request failed with error message `msg`
     *
     * # Errors
     *
     * This method only returns `Err` for internal logic failures. HIBP API errors are
     * captured per-cipher in the `exposed_result` field as `ExposedPasswordResult::Error(msg)`.
     * @param {CipherLoginDetails[]} login_details
     * @param {CipherRiskOptions} options
     * @returns {Promise<CipherRiskResult[]>}
     */
    compute_risk(login_details, options) {
        const ptr0 = passArrayJsValueToWasm0(login_details, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.cipherriskclient_compute_risk(this.__wbg_ptr, ptr0, len0, addHeapObject(options));
        return takeObject(ret);
    }
    /**
     * Build password reuse map for a list of login ciphers.
     *
     * Returns a map where keys are passwords and values are the number of times
     * each password appears in the provided list. This map can be passed to `compute_risk()`
     * to enable password reuse detection.
     * @param {CipherLoginDetails[]} login_details
     * @returns {PasswordReuseMap}
     */
    password_reuse_map(login_details) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArrayJsValueToWasm0(login_details, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.cipherriskclient_password_reuse_map(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) CipherRiskClient.prototype[Symbol.dispose] = CipherRiskClient.prototype.free;

/**
 * @enum {1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}
 */
export const CipherType = Object.freeze({
    Login: 1, "1": "Login",
    SecureNote: 2, "2": "SecureNote",
    Card: 3, "3": "Card",
    Identity: 4, "4": "Identity",
    SshKey: 5, "5": "SshKey",
    BankAccount: 6, "6": "BankAccount",
    DriversLicense: 7, "7": "DriversLicense",
    Passport: 8, "8": "Passport",
});

export class CiphersClient {
    static __wrap(ptr) {
        const obj = Object.create(CiphersClient.prototype);
        obj.__wbg_ptr = ptr;
        CiphersClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CiphersClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_ciphersclient_free(ptr, 0);
    }
    /**
     * Returns a new client for performing admin operations.
     * Uses the admin server API endpoints and does not modify local state.
     * @returns {CipherAdminClient}
     */
    admin() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.ciphersclient_admin(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return CipherAdminClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Updates collection membership for multiple [`Cipher`](crate::Cipher) objects.
     *
     * When `remove_collections` is `true`, the given collection IDs are removed from each cipher.
     * When `false`, they are added without introducing duplicates.
     * @param {OrganizationId} organization_id
     * @param {CipherId[]} cipher_ids
     * @param {CollectionId[]} collection_ids
     * @param {boolean} remove_collections
     * @returns {Promise<void>}
     */
    bulk_update_collections(organization_id, cipher_ids, collection_ids, remove_collections) {
        const val3 = +remove_collections;
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArrayJsValueToWasm0(cipher_ids, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passArrayJsValueToWasm0(collection_ids, wasm.__wbindgen_malloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { for (let i = 0; i < len1; i++) dropObject(getDataViewMemory0().getUint32(ptr1 + 4 * i, true)); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
            if (ptr0) { for (let i = 0; i < len0; i++) dropObject(getDataViewMemory0().getUint32(ptr0 + 4 * i, true)); wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
            throw e;
        }
        const ret = wasm.ciphersclient_bulk_update_collections(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0, ptr1, len1, val3);
        return takeObject(ret);
    }
    /**
     * Creates a new [Cipher] and saves it to the server.
     * @param {CipherCreateRequest} request
     * @returns {Promise<CipherView>}
     */
    create(request) {
        const ret = wasm.ciphersclient_create(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * @param {Cipher} cipher
     * @returns {Promise<CipherView>}
     */
    decrypt(cipher) {
        const ret = wasm.ciphersclient_decrypt(this.__wbg_ptr, addHeapObject(cipher));
        return takeObject(ret);
    }
    /**
     * Decrypt cipher list. Fails if any cipher fails to decrypt.
     * @param {Cipher[]} ciphers
     * @returns {Promise<CipherListView[]>}
     */
    decrypt_list(ciphers) {
        const ptr0 = passArrayJsValueToWasm0(ciphers, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_decrypt_list(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Decrypt full cipher list
     * Returns both successfully fully decrypted ciphers and any that failed to decrypt
     * @param {Cipher[]} ciphers
     * @returns {Promise<DecryptCipherResult>}
     */
    decrypt_list_full_with_failures(ciphers) {
        const ptr0 = passArrayJsValueToWasm0(ciphers, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_decrypt_list_full_with_failures(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Decrypt cipher list with failures
     * Returns both successfully decrypted ciphers and any that failed to decrypt
     * @param {Cipher[]} ciphers
     * @returns {Promise<DecryptCipherListResult>}
     */
    decrypt_list_with_failures(ciphers) {
        const ptr0 = passArrayJsValueToWasm0(ciphers, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_decrypt_list_with_failures(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Deletes the [Cipher] with the matching [CipherId] from the server.
     * @param {CipherId} cipher_id
     * @returns {Promise<void>}
     */
    delete(cipher_id) {
        const ret = wasm.ciphersclient_delete(this.__wbg_ptr, addHeapObject(cipher_id));
        return takeObject(ret);
    }
    /**
     * Deletes all [Cipher] objects with a matching [CipherId] from the server.
     * @param {CipherId[]} cipher_ids
     * @param {OrganizationId | null} [organization_id]
     * @returns {Promise<void>}
     */
    delete_many(cipher_ids, organization_id) {
        const ptr0 = passArrayJsValueToWasm0(cipher_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_delete_many(this.__wbg_ptr, ptr0, len0, isLikeNone(organization_id) ? 0 : addHeapObject(organization_id));
        return takeObject(ret);
    }
    /**
     * Edit an existing [Cipher] and save it to the server.
     * @param {CipherEditRequest} request
     * @returns {Promise<CipherView>}
     */
    edit(request) {
        const ret = wasm.ciphersclient_edit(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Edit a PAM-gated [`Cipher`] whose secrets were revealed under an active lease.
     *
     * [`CiphersClient::edit`] builds its original from local state, which for a gated cipher only
     * ever holds the partial copy, and so refuses. Pass the full view obtained from the
     * lease-authorised read as `original_cipher_view` — it is what password history is diffed
     * against.
     *
     * The returned view reflects what was persisted, so it is partial: the server withholds
     * secrets from a gated write-return. The caller keeps its own full copy in memory.
     * @param {CipherEditRequest} request
     * @param {CipherView} original_cipher_view
     * @returns {Promise<CipherView>}
     */
    edit_gated(request, original_cipher_view) {
        const ret = wasm.ciphersclient_edit_gated(this.__wbg_ptr, addHeapObject(request), addHeapObject(original_cipher_view));
        return takeObject(ret);
    }
    /**
     * Update only `folder_id` and `favorite` on an existing [Cipher].
     *
     * Intended for users who do not have edit permissions on the cipher, but
     * are still allowed to change these personal organization fields.
     * @param {CipherPartialEditRequest} request
     * @returns {Promise<CipherView>}
     */
    edit_partial(request) {
        const ret = wasm.ciphersclient_edit_partial(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * @param {CipherView} cipher_view
     * @returns {Promise<EncryptionContext>}
     */
    encrypt(cipher_view) {
        const ret = wasm.ciphersclient_encrypt(this.__wbg_ptr, addHeapObject(cipher_view));
        return takeObject(ret);
    }
    /**
     * Encrypt a cipher with the provided key. This should only be used when rotating encryption
     * keys in the Web client.
     *
     * Until key rotation is fully implemented in the SDK, this method must be provided the new
     * symmetric key in base64 format. See PM-23084
     *
     * The cipher key is wrapped with the new key. A cipher key is generated if the cipher
     * does not already have one.
     *
     * Returns [`CipherError::AttachmentsWithoutKeys`] if any attachment lacks its own key.
     * @param {CipherView} cipher_view
     * @param {B64} new_key
     * @returns {Promise<EncryptionContext>}
     */
    encrypt_cipher_for_rotation(cipher_view, new_key) {
        const ret = wasm.ciphersclient_encrypt_cipher_for_rotation(this.__wbg_ptr, addHeapObject(cipher_view), addHeapObject(new_key));
        return takeObject(ret);
    }
    /**
     * Encrypt a list of cipher views.
     *
     * This method attempts to encrypt all ciphers in the list. If any cipher
     * fails to encrypt, the entire operation fails and an error is returned.
     * @param {CipherView[]} cipher_views
     * @returns {Promise<EncryptionContext[]>}
     */
    encrypt_list(cipher_views) {
        const ptr0 = passArrayJsValueToWasm0(cipher_views, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_encrypt_list(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Get [Cipher] by ID from state and decrypt it to a [CipherView].
     * @param {CipherId} cipher_id
     * @returns {Promise<CipherView>}
     */
    get(cipher_id) {
        const ret = wasm.ciphersclient_get(this.__wbg_ptr, addHeapObject(cipher_id));
        return takeObject(ret);
    }
    /**
     * Get all ciphers from state and decrypt them to full [CipherView], returning both
     * successes and failures. This method will not fail when some ciphers fail to decrypt,
     * allowing for graceful handling of corrupted or problematic cipher data.
     * @returns {Promise<DecryptCipherResult>}
     */
    get_all() {
        const ret = wasm.ciphersclient_get_all(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Get all ciphers from state and decrypt them to [crate::CipherListView], returning both
     * successes and failures. This method will not fail when some ciphers fail to decrypt,
     * allowing for graceful handling of corrupted or problematic cipher data.
     * @returns {Promise<DecryptCipherListResult>}
     */
    list() {
        const ret = wasm.ciphersclient_list(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Moves multiple [`Cipher`](crate::Cipher) objects to a folder, or clears their folder when
     * `folder_id` is `None`.
     * @param {CipherId[]} cipher_ids
     * @param {FolderId | null} [folder_id]
     * @returns {Promise<void>}
     */
    move_many(cipher_ids, folder_id) {
        const ptr0 = passArrayJsValueToWasm0(cipher_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_move_many(this.__wbg_ptr, ptr0, len0, isLikeNone(folder_id) ? 0 : addHeapObject(folder_id));
        return takeObject(ret);
    }
    /**
     * @param {CipherView} cipher_view
     * @param {OrganizationId} organization_id
     * @returns {CipherView}
     */
    move_to_organization(cipher_view, organization_id) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.ciphersclient_move_to_organization(retptr, this.__wbg_ptr, addHeapObject(cipher_view), addHeapObject(organization_id));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Restores a soft-deleted cipher on the server.
     * @param {CipherId} cipher_id
     * @returns {Promise<CipherView>}
     */
    restore(cipher_id) {
        const ret = wasm.ciphersclient_restore(this.__wbg_ptr, addHeapObject(cipher_id));
        return takeObject(ret);
    }
    /**
     * Restores multiple soft-deleted ciphers on the server.
     * @param {CipherId[]} cipher_ids
     * @returns {Promise<DecryptCipherListResult>}
     */
    restore_many(cipher_ids) {
        const ptr0 = passArrayJsValueToWasm0(cipher_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_restore_many(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Temporary method used to re-encrypt FIDO2 credentials for a cipher view.
     * Necessary until the TS clients utilize the SDK entirely for FIDO2 credentials management.
     * TS clients create decrypted FIDO2 credentials that need to be encrypted manually when
     * encrypting the rest of the CipherView.
     * TODO: Remove once TS passkey provider implementation uses SDK - PM-8313
     * @param {CipherView} cipher_view
     * @param {Fido2CredentialFullView[]} fido2_credentials
     * @returns {CipherView}
     */
    set_fido2_credentials(cipher_view, fido2_credentials) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArrayJsValueToWasm0(fido2_credentials, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.ciphersclient_set_fido2_credentials(retptr, this.__wbg_ptr, addHeapObject(cipher_view), ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Moves a cipher into an organization, adds it to collections, and calls the share_cipher API.
     * @param {CipherView} cipher_view
     * @param {OrganizationId} organization_id
     * @param {CollectionId[]} collection_ids
     * @param {CipherView | null} [original_cipher_view]
     * @returns {Promise<CipherView>}
     */
    share_cipher(cipher_view, organization_id, collection_ids, original_cipher_view) {
        const ptr0 = passArrayJsValueToWasm0(collection_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_share_cipher(this.__wbg_ptr, addHeapObject(cipher_view), addHeapObject(organization_id), ptr0, len0, isLikeNone(original_cipher_view) ? 0 : addHeapObject(original_cipher_view));
        return takeObject(ret);
    }
    /**
     * Moves a group of ciphers into an organization, adds them to collections, and calls the
     * share_ciphers API.
     * @param {CipherView[]} cipher_views
     * @param {OrganizationId} organization_id
     * @param {CollectionId[]} collection_ids
     * @returns {Promise<CipherView[]>}
     */
    share_ciphers_bulk(cipher_views, organization_id, collection_ids) {
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArrayJsValueToWasm0(cipher_views, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passArrayJsValueToWasm0(collection_ids, wasm.__wbindgen_malloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { for (let i = 0; i < len1; i++) dropObject(getDataViewMemory0().getUint32(ptr1 + 4 * i, true)); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
            if (ptr0) { for (let i = 0; i < len0; i++) dropObject(getDataViewMemory0().getUint32(ptr0 + 4 * i, true)); wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
            throw e;
        }
        const ret = wasm.ciphersclient_share_ciphers_bulk(this.__wbg_ptr, ptr0, len0, addHeapObject(organization_id), ptr1, len1);
        return takeObject(ret);
    }
    /**
     * Soft-deletes the [Cipher] with the matching [CipherId] from the server.
     * @param {CipherId} cipher_id
     * @returns {Promise<void>}
     */
    soft_delete(cipher_id) {
        const ret = wasm.ciphersclient_soft_delete(this.__wbg_ptr, addHeapObject(cipher_id));
        return takeObject(ret);
    }
    /**
     * Soft-deletes all [Cipher] objects for the given [CipherId]s from the server.
     * @param {CipherId[]} cipher_ids
     * @param {OrganizationId | null} [organization_id]
     * @returns {Promise<void>}
     */
    soft_delete_many(cipher_ids, organization_id) {
        const ptr0 = passArrayJsValueToWasm0(cipher_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_soft_delete_many(this.__wbg_ptr, ptr0, len0, isLikeNone(organization_id) ? 0 : addHeapObject(organization_id));
        return takeObject(ret);
    }
    /**
     * Adds the cipher matched by [CipherId] to any number of collections on the server.
     * @param {CipherId} cipher_id
     * @param {CollectionId[]} collection_ids
     * @returns {Promise<CipherView>}
     */
    update_collection(cipher_id, collection_ids) {
        const ptr0 = passArrayJsValueToWasm0(collection_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ciphersclient_update_collection(this.__wbg_ptr, addHeapObject(cipher_id), ptr0, len0);
        return takeObject(ret);
    }
}
if (Symbol.dispose) CiphersClient.prototype[Symbol.dispose] = CiphersClient.prototype.free;

/**
 * Type of collection
 * @enum {0 | 1}
 */
export const CollectionType = Object.freeze({
    /**
     * Default collection type. Can be assigned by an organization to user(s) or group(s)
     */
    SharedCollection: 0, "0": "SharedCollection",
    /**
     * Default collection assigned to a user for an organization that has
     * OrganizationDataOwnership (formerly PersonalOwnership) policy enabled.
     */
    DefaultUserCollection: 1, "1": "DefaultUserCollection",
});

export class CollectionViewNodeItem {
    static __wrap(ptr) {
        const obj = Object.create(CollectionViewNodeItem.prototype);
        obj.__wbg_ptr = ptr;
        CollectionViewNodeItemFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CollectionViewNodeItemFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_collectionviewnodeitem_free(ptr, 0);
    }
    /**
     * @returns {AncestorMap}
     */
    get_ancestors() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.collectionviewnodeitem_get_ancestors(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @returns {CollectionView[]}
     */
    get_children() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.collectionviewnodeitem_get_children(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @returns {CollectionView}
     */
    get_item() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.collectionviewnodeitem_get_item(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @returns {CollectionView | undefined}
     */
    get_parent() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.collectionviewnodeitem_get_parent(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) CollectionViewNodeItem.prototype[Symbol.dispose] = CollectionViewNodeItem.prototype.free;

export class CollectionViewTree {
    static __wrap(ptr) {
        const obj = Object.create(CollectionViewTree.prototype);
        obj.__wbg_ptr = ptr;
        CollectionViewTreeFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CollectionViewTreeFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_collectionviewtree_free(ptr, 0);
    }
    /**
     * @returns {CollectionViewNodeItem[]}
     */
    get_flat_items() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.collectionviewtree_get_flat_items(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {CollectionView} collection_view
     * @returns {CollectionViewNodeItem | undefined}
     */
    get_item_for_view(collection_view) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.collectionviewtree_get_item_for_view(retptr, this.__wbg_ptr, addHeapObject(collection_view));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return r0 === 0 ? undefined : CollectionViewNodeItem.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @returns {CollectionViewNodeItem[]}
     */
    get_root_items() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.collectionviewtree_get_root_items(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) CollectionViewTree.prototype[Symbol.dispose] = CollectionViewTree.prototype.free;

export class CollectionsClient {
    static __wrap(ptr) {
        const obj = Object.create(CollectionsClient.prototype);
        obj.__wbg_ptr = ptr;
        CollectionsClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CollectionsClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_collectionsclient_free(ptr, 0);
    }
    /**
     * @param {Collection} collection
     * @returns {CollectionView}
     */
    decrypt(collection) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.collectionsclient_decrypt(retptr, this.__wbg_ptr, addHeapObject(collection));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {Collection[]} collections
     * @returns {CollectionView[]}
     */
    decrypt_list(collections) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArrayJsValueToWasm0(collections, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.collectionsclient_decrypt_list(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v2 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Decrypts a list of collections, returning successes and failures separately.
     *
     * Unlike `decrypt_list`, a single collection that fails to decrypt (e.g. due to a missing
     * organization key) does not abort the entire batch — it is returned in `failures` instead.
     * @param {Collection[]} collections
     * @returns {DecryptCollectionListResult}
     */
    decrypt_list_with_failures(collections) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArrayJsValueToWasm0(collections, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.collectionsclient_decrypt_list_with_failures(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Encrypts a [CollectionView] into an encrypted [Collection] using the organization key.
     * @param {CollectionView} collection_view
     * @returns {Collection}
     */
    encrypt(collection_view) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.collectionsclient_encrypt(retptr, this.__wbg_ptr, addHeapObject(collection_view));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Encrypts a list of [CollectionView]s into encrypted [Collection]s using the organization
     * key.
     * @param {CollectionView[]} collection_views
     * @returns {Collection[]}
     */
    encrypt_list(collection_views) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArrayJsValueToWasm0(collection_views, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.collectionsclient_encrypt_list(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v2 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     *
     * Returns the vector of CollectionView objects in a tree structure based on its implemented
     * path().
     * @param {CollectionView[]} collections
     * @returns {CollectionViewTree}
     */
    get_collection_tree(collections) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArrayJsValueToWasm0(collections, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.collectionsclient_get_collection_tree(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return CollectionViewTree.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) CollectionsClient.prototype[Symbol.dispose] = CollectionsClient.prototype.free;

/**
 * The flow a request belongs to.
 *
 * Used for domain separation, so that a response produced for one
 * connector can't be accepted by a pending request of another.
 * @enum {0}
 */
export const Connector = Object.freeze({
    /**
     * WebAuthn assertion in the browser, e.g. for login with passkey.
     */
    WebAuthnAssertion: 0, "0": "WebAuthnAssertion",
});

/**
 * Tells you which cryptographic algorithms to use for the current account and environment.
 *
 * Some environments are restricted in which algorithms they may use — for example, government
 * (FedRAMP) deployments must use FIPS-approved algorithms. Ask this client which algorithm to use
 * instead of picking one yourself, so the choice stays correct as those rules change.
 */
export class CryptoCipherSuiteClient {
    static __wrap(ptr) {
        const obj = Object.create(CryptoCipherSuiteClient.prototype);
        obj.__wbg_ptr = ptr;
        CryptoCipherSuiteClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CryptoCipherSuiteClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_cryptociphersuiteclient_free(ptr, 0);
    }
    /**
     * Returns the KDF a new account should use in the current environment.
     *
     * In a FIPS (gov) environment the FIPS-approved PBKDF2 is used; otherwise the modern Argon2id
     * default.
     * @returns {Kdf}
     */
    default_kdf_for_new_account() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.cryptociphersuiteclient_default_kdf_for_new_account(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Returns whether the given KDF is allowed in the current environment.
     *
     * Intended for surfaces that let a user pick a KDF (e.g. the Change KDF settings screen): the
     * caller can validate or filter the options it offers. In a FIPS (gov) environment only PBKDF2
     * is allowed; otherwise every supported KDF is allowed.
     * @param {Kdf} kdf
     * @returns {boolean}
     */
    is_kdf_compliant(kdf) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.cryptociphersuiteclient_is_kdf_compliant(retptr, this.__wbg_ptr, addHeapObject(kdf));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return r0 !== 0;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) CryptoCipherSuiteClient.prototype[Symbol.dispose] = CryptoCipherSuiteClient.prototype.free;

/**
 * A client for the crypto operations.
 */
export class CryptoClient {
    static __wrap(ptr) {
        const obj = Object.create(CryptoClient.prototype);
        obj.__wbg_ptr = ptr;
        CryptoClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CryptoClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_cryptoclient_free(ptr, 0);
    }
    /**
     * A stop gap-solution for decrypting with the local user data key, until the WASM client's
     * password generator history encryption and email forwarders encryption is fully migrated to
     * SDK.
     * @param {string} encrypted_plaintext
     * @returns {string}
     */
    decrypt_with_local_user_data_key(encrypted_plaintext) {
        let deferred3_0;
        let deferred3_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(encrypted_plaintext, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.cryptoclient_decrypt_with_local_user_data_key(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr2 = r0;
            var len2 = r1;
            if (r3) {
                ptr2 = 0; len2 = 0;
                throw takeObject(r2);
            }
            deferred3_0 = ptr2;
            deferred3_1 = len2;
            return getStringFromWasm0(ptr2, len2);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
        }
    }
    /**
     * Stops unlock from running local state migrations: the V1 to V2 PIN migration and the
     * ephemeral PIN envelope reseal. Unlock handlers also read this setting, for example the
     * encrypted migrator does not schedule its background migrations.
     *
     * For applications running several clients for one user at once, e.g. a browser extension's
     * popups next to its background. Concurrent migrations race on the same state, so all but one
     * client should call this.
     */
    disable_local_unlock_migrations() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.cryptoclient_disable_local_unlock_migrations(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * A stop gap-solution for encrypting with the local user data key, until the WASM client's
     * password generator history encryption and email forwarders encryption is fully migrated to
     * SDK.
     * @param {string} plaintext
     * @returns {string}
     */
    encrypt_with_local_user_data_key(plaintext) {
        let deferred3_0;
        let deferred3_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(plaintext, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.cryptoclient_encrypt_with_local_user_data_key(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr2 = r0;
            var len2 = r1;
            if (r3) {
                ptr2 = 0; len2 = 0;
                throw takeObject(r2);
            }
            deferred3_0 = ptr2;
            deferred3_1 = len2;
            return getStringFromWasm0(ptr2, len2);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
        }
    }
    /**
     * Protects the current user key with the provided PIN. The result can be stored and later
     * used to initialize another client instance by using the PIN and the PIN key with
     * `initialize_user_crypto`.
     * @param {string} pin
     * @returns {EnrollPinResponse}
     */
    enroll_pin(pin) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(pin, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.cryptoclient_enroll_pin(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Protects the current user key with the provided PIN. The result can be stored and later
     * used to initialize another client instance by using the PIN and the PIN key with
     * `initialize_user_crypto`. The provided pin is encrypted with the user key.
     * @param {string} encrypted_pin
     * @returns {EnrollPinResponse}
     */
    enroll_pin_with_encrypted_pin(encrypted_pin) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(encrypted_pin, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.cryptoclient_enroll_pin_with_encrypted_pin(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Takes a raw key and returns the corresponding key id. This is used for the biometrics
     * subsystem and should be removed after moving over biometric management to the SDK.
     * @param {Uint8Array | number[]} key
     * @returns {Uint8Array | undefined}
     */
    static get_key_id_for_symmetric_key(key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArray8ToWasm0(key, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.cryptoclient_get_key_id_for_symmetric_key(retptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            let v2;
            if (r0 !== 0) {
                v2 = getArrayU8FromWasm0(r0, r1).slice();
                wasm.__wbindgen_free(r0, r1 * 1, 1);
            }
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * ⚠️⚠️⚠️ HAZMAT WARNING: DO NOT USE THIS ⚠️⚠️⚠️
     *
     * Get the uses's decrypted encryption key. Note: It's very important
     * to keep this key safe, as it can be used to decrypt all of the user's data. It is
     * only permitted to use for a transition period where side effects such as biometrics
     * and never-lock are set from within the client code.
     * @returns {Promise<B64>}
     */
    get_user_encryption_key() {
        const ret = wasm.cryptoclient_get_user_encryption_key(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Initialization method for the organization crypto. Needs to be called after
     * `initialize_user_crypto` but before any other crypto operations.
     * @param {InitOrgCryptoRequest} req
     * @returns {Promise<void>}
     */
    initialize_org_crypto(req) {
        const ret = wasm.cryptoclient_initialize_org_crypto(this.__wbg_ptr, addHeapObject(req));
        return takeObject(ret);
    }
    /**
     * Initialization method for the user crypto. Needs to be called before any other crypto
     * operations.
     * @param {InitUserCryptoRequest} req
     * @returns {Promise<void>}
     */
    initialize_user_crypto(req) {
        const ret = wasm.cryptoclient_initialize_user_crypto(this.__wbg_ptr, addHeapObject(req));
        return takeObject(ret);
    }
    /**
     * Create the data necessary to update the user's kdf settings. The user's encryption key is
     * re-encrypted for the password under the new kdf settings. This returns the re-encrypted
     * user key and the new password hash but does not update sdk state.
     *
     * Note: This is deprecated. Please use the user-crypto-management client instead.
     * @param {string} password
     * @param {Kdf} kdf
     * @returns {Promise<UpdateKdfResponse>}
     */
    make_update_kdf(password, kdf) {
        const ptr0 = passStringToWasm0(password, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.cryptoclient_make_update_kdf(this.__wbg_ptr, ptr0, len0, addHeapObject(kdf));
        return takeObject(ret);
    }
    /**
     * Re-initialize the user's cryptographic state during an unlock session.
     *
     * Requires the SDK to be unlocked. Replaces the in-memory account
     * cryptographic state with the provided one, and upgrades the active user key from V1 to V2.
     * @param {ReinitUserCryptoRequest} req
     * @returns {Promise<void>}
     */
    reinit_user_crypto(req) {
        const ret = wasm.cryptoclient_reinit_user_crypto(this.__wbg_ptr, addHeapObject(req));
        return takeObject(ret);
    }
}
if (Symbol.dispose) CryptoClient.prototype[Symbol.dispose] = CryptoClient.prototype.free;

/**
 * Client for the key management work that runs on every sync.
 */
export class CryptoSyncHandlerClient {
    static __wrap(ptr) {
        const obj = Object.create(CryptoSyncHandlerClient.prototype);
        obj.__wbg_ptr = ptr;
        CryptoSyncHandlerClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CryptoSyncHandlerClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_cryptosynchandlerclient_free(ptr, 0);
    }
    /**
     * Runs the key management sync work. Call this after each sync, once the user's cryptographic
     * state has been applied.
     * @param {CryptoSyncData} data
     * @returns {Promise<void>}
     */
    on_sync(data) {
        const ret = wasm.cryptosynchandlerclient_on_sync(this.__wbg_ptr, addHeapObject(data));
        return takeObject(ret);
    }
}
if (Symbol.dispose) CryptoSyncHandlerClient.prototype[Symbol.dispose] = CryptoSyncHandlerClient.prototype.free;

/**
 * Client for emergency access operations, performed as the grantor or the grantee.
 */
export class EmergencyAccessClient {
    static __wrap(ptr) {
        const obj = Object.create(EmergencyAccessClient.prototype);
        obj.__wbg_ptr = ptr;
        EmergencyAccessClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        EmergencyAccessClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_emergencyaccessclient_free(ptr, 0);
    }
    /**
     * Accepts an emergency access invite with the `token` from the invite email. Step 2 of the
     * setup; the grantor confirms next.
     *
     * Called by the grantee.
     * @param {EmergencyAccessId} emergency_access_id
     * @param {string} token
     * @returns {Promise<void>}
     */
    accept(emergency_access_id, token) {
        const ptr0 = passStringToWasm0(token, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.emergencyaccessclient_accept(this.__wbg_ptr, addHeapObject(emergency_access_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Approves the grantee's access request before the wait time passes.
     *
     * Called by the grantor.
     * @param {EmergencyAccessId} emergency_access_id
     * @returns {Promise<void>}
     */
    approve(emergency_access_id) {
        const ret = wasm.emergencyaccessclient_approve(this.__wbg_ptr, addHeapObject(emergency_access_id));
        return takeObject(ret);
    }
    /**
     * Shares the current user's user key with the grantee. Step 3 of the setup.
     *
     * `grantee_public_key` is the base64 SPKI DER or COSE_Key public key the user verified through
     * the grantee's fingerprint. It is never fetched here, so an unverified key can't slip in.
     *
     * Called by the grantor.
     * @param {EmergencyAccessId} emergency_access_id
     * @param {B64} grantee_public_key
     * @returns {Promise<void>}
     */
    confirm(emergency_access_id, grantee_public_key) {
        const ret = wasm.emergencyaccessclient_confirm(this.__wbg_ptr, addHeapObject(emergency_access_id), addHeapObject(grantee_public_key));
        return takeObject(ret);
    }
    /**
     * Deletes an emergency access.
     *
     * Called by either the grantor or the grantee.
     * @param {EmergencyAccessId} emergency_access_id
     * @returns {Promise<void>}
     */
    delete(emergency_access_id) {
        const ret = wasm.emergencyaccessclient_delete(this.__wbg_ptr, addHeapObject(emergency_access_id));
        return takeObject(ret);
    }
    /**
     * Fetches an emergency access the current user granted.
     *
     * Called by the grantor.
     * @param {EmergencyAccessId} emergency_access_id
     * @returns {Promise<GranteeEmergencyAccess>}
     */
    get(emergency_access_id) {
        const ret = wasm.emergencyaccessclient_get(this.__wbg_ptr, addHeapObject(emergency_access_id));
        return takeObject(ret);
    }
    /**
     * Fetches the policies of the organizations the grantor owns, to enforce them on the new
     * master password during a takeover.
     *
     * The server only returns policies when the grantor owns an organization: other members are
     * removed from their organizations on takeover, so their policies don't apply.
     *
     * Called by the grantee.
     * @param {EmergencyAccessId} emergency_access_id
     * @returns {Promise<Policy[]>}
     */
    get_grantor_policies(emergency_access_id) {
        const ret = wasm.emergencyaccessclient_get_grantor_policies(this.__wbg_ptr, addHeapObject(emergency_access_id));
        return takeObject(ret);
    }
    /**
     * Requests access to the grantor's account. Access is granted once the grantor approves or
     * the wait time passes.
     *
     * Called by the grantee.
     * @param {EmergencyAccessId} emergency_access_id
     * @returns {Promise<void>}
     */
    initiate(emergency_access_id) {
        const ret = wasm.emergencyaccessclient_initiate(this.__wbg_ptr, addHeapObject(emergency_access_id));
        return takeObject(ret);
    }
    /**
     * Invites `grantee_email` to become a trusted emergency contact. Step 1 of the setup; the
     * grantee accepts next.
     *
     * Called by the grantor.
     * @param {string} grantee_email
     * @param {EmergencyAccessType} type
     * @param {number} wait_time_days
     * @returns {Promise<void>}
     */
    invite(grantee_email, type, wait_time_days) {
        const val2 = +type;
        const val3 = +wait_time_days;
        const ptr0 = passStringToWasm0(grantee_email, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.emergencyaccessclient_invite(this.__wbg_ptr, ptr0, len0, val2, val3);
        return takeObject(ret);
    }
    /**
     * Lists the emergency accesses granted to the current user, one per grantor.
     *
     * Called by the grantee.
     * @returns {Promise<GrantorEmergencyAccess[]>}
     */
    list_granted() {
        const ret = wasm.emergencyaccessclient_list_granted(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Lists the emergency accesses the current user granted, one per trusted contact.
     *
     * Called by the grantor.
     * @returns {Promise<GranteeEmergencyAccess[]>}
     */
    list_trusted() {
        const ret = wasm.emergencyaccessclient_list_trusted(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Re-sends the invite email of an emergency access the grantee has not accepted yet.
     *
     * Called by the grantor.
     * @param {EmergencyAccessId} emergency_access_id
     * @returns {Promise<void>}
     */
    reinvite(emergency_access_id) {
        const ret = wasm.emergencyaccessclient_reinvite(this.__wbg_ptr, addHeapObject(emergency_access_id));
        return takeObject(ret);
    }
    /**
     * Rejects the grantee's access request.
     *
     * Called by the grantor.
     * @param {EmergencyAccessId} emergency_access_id
     * @returns {Promise<void>}
     */
    reject(emergency_access_id) {
        const ret = wasm.emergencyaccessclient_reject(this.__wbg_ptr, addHeapObject(emergency_access_id));
        return takeObject(ret);
    }
    /**
     * Sets a new master password on the grantor's account of an approved takeover emergency
     * access.
     *
     * `grantor_email` is used as salt when the server doesn't return one.
     *
     * Called by the grantee.
     * @param {EmergencyAccessId} emergency_access_id
     * @param {string} new_password
     * @param {string} grantor_email
     * @returns {Promise<void>}
     */
    takeover(emergency_access_id, new_password, grantor_email) {
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passStringToWasm0(new_password, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passStringToWasm0(grantor_email, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.emergencyaccessclient_takeover(this.__wbg_ptr, addHeapObject(emergency_access_id), ptr0, len0, ptr1, len1);
        return takeObject(ret);
    }
    /**
     * Changes the access type and wait time of an emergency access.
     *
     * Called by the grantor.
     * @param {EmergencyAccessId} emergency_access_id
     * @param {EmergencyAccessType} type
     * @param {number} wait_time_days
     * @returns {Promise<void>}
     */
    update(emergency_access_id, type, wait_time_days) {
        const val1 = +type;
        const val2 = +wait_time_days;
        const ret = wasm.emergencyaccessclient_update(this.__wbg_ptr, addHeapObject(emergency_access_id), val1, val2);
        return takeObject(ret);
    }
    /**
     * Fetches and decrypts the grantor's vault items of an approved view-only emergency access.
     * @param {EmergencyAccessId} emergency_access_id
     * @returns {Promise<DecryptCipherResult>}
     */
    view_vault_items(emergency_access_id) {
        const ret = wasm.emergencyaccessclient_view_vault_items(this.__wbg_ptr, addHeapObject(emergency_access_id));
        return takeObject(ret);
    }
}
if (Symbol.dispose) EmergencyAccessClient.prototype[Symbol.dispose] = EmergencyAccessClient.prototype.free;

/**
 * Where an emergency access is in its lifecycle.
 * @enum {0 | 1 | 2 | 3 | 4}
 */
export const EmergencyAccessStatus = Object.freeze({
    /**
     * The grantor invited the grantee.
     */
    Invited: 0, "0": "Invited",
    /**
     * The grantee accepted the invite.
     */
    Accepted: 1, "1": "Accepted",
    /**
     * The grantor shared their user key with the grantee.
     */
    Confirmed: 2, "2": "Confirmed",
    /**
     * The grantee requested access and is waiting for approval or the wait time to pass.
     */
    RecoveryInitiated: 3, "3": "RecoveryInitiated",
    /**
     * Access was granted to the grantee.
     */
    RecoveryApproved: 4, "4": "RecoveryApproved",
});

/**
 * What the grantee may do once access is granted.
 * @enum {0 | 1}
 */
export const EmergencyAccessType = Object.freeze({
    /**
     * The grantee may view the grantor's vault.
     */
    View: 0, "0": "View",
    /**
     * The grantee may reset the grantor's master password and take over the account.
     */
    Takeover: 1, "1": "Takeover",
});

/**
 * Schedules the background encrypted migrations of the account.
 */
export class EncryptedMigratorClient {
    static __wrap(ptr) {
        const obj = Object.create(EncryptedMigratorClient.prototype);
        obj.__wbg_ptr = ptr;
        EncryptedMigratorClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        EncryptedMigratorClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_encryptedmigratorclient_free(ptr, 0);
    }
    /**
     * Schedules the background migrations of the client's user after a short delay, replacing a
     * scheduled run that has not started.
     *
     * A trigger during a run, for example a sync that the server pushes before the run ends,
     * schedules one more run after the run ends.
     */
    trigger_background_migrations() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.encryptedmigratorclient_trigger_background_migrations(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) EncryptedMigratorClient.prototype[Symbol.dispose] = EncryptedMigratorClient.prototype.free;

export class ExporterClient {
    static __wrap(ptr) {
        const obj = Object.create(ExporterClient.prototype);
        obj.__wbg_ptr = ptr;
        ExporterClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ExporterClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_exporterclient_free(ptr, 0);
    }
    /**
     * Credential Exchange Format (CXF)
     *
     * *Warning:* Expect this API to be unstable, and it will change in the future.
     *
     * For use with Apple using [ASCredentialExportManager](https://developer.apple.com/documentation/authenticationservices/ascredentialexportmanager).
     * Ideally, the input should be immediately serialized from [ASImportableAccount](https://developer.apple.com/documentation/authenticationservices/asimportableaccount).
     * @param {Account} account
     * @param {Cipher[]} ciphers
     * @returns {string}
     */
    export_cxf(account, ciphers) {
        let deferred3_0;
        let deferred3_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArrayJsValueToWasm0(ciphers, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.exporterclient_export_cxf(retptr, this.__wbg_ptr, addHeapObject(account), ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr2 = r0;
            var len2 = r1;
            if (r3) {
                ptr2 = 0; len2 = 0;
                throw takeObject(r2);
            }
            deferred3_0 = ptr2;
            deferred3_1 = len2;
            return getStringFromWasm0(ptr2, len2);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
        }
    }
    /**
     * @param {Collection[]} collections
     * @param {Cipher[]} ciphers
     * @param {ExportFormat} format
     * @returns {string}
     */
    export_organization_vault(collections, ciphers, format) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArrayJsValueToWasm0(collections, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArrayJsValueToWasm0(ciphers, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { for (let i = 0; i < len1; i++) dropObject(getDataViewMemory0().getUint32(ptr1 + 4 * i, true)); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
                if (ptr0) { for (let i = 0; i < len0; i++) dropObject(getDataViewMemory0().getUint32(ptr0 + 4 * i, true)); wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
                throw e;
            }
            wasm.exporterclient_export_organization_vault(retptr, this.__wbg_ptr, ptr0, len0, ptr1, len1, addHeapObject(format));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
    /**
     * @param {Folder[]} folders
     * @param {Cipher[]} ciphers
     * @param {ExportFormat} format
     * @returns {Promise<string>}
     */
    export_vault(folders, ciphers, format) {
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArrayJsValueToWasm0(folders, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passArrayJsValueToWasm0(ciphers, wasm.__wbindgen_malloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { for (let i = 0; i < len1; i++) dropObject(getDataViewMemory0().getUint32(ptr1 + 4 * i, true)); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
            if (ptr0) { for (let i = 0; i < len0; i++) dropObject(getDataViewMemory0().getUint32(ptr0 + 4 * i, true)); wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
            throw e;
        }
        const ret = wasm.exporterclient_export_vault(this.__wbg_ptr, ptr0, len0, ptr1, len1, addHeapObject(format));
        return takeObject(ret);
    }
    /**
     * Credential Exchange Format (CXF)
     *
     * *Warning:* Expect this API to be unstable, and it will change in the future.
     *
     * For use with Apple using [ASCredentialExportManager](https://developer.apple.com/documentation/authenticationservices/ascredentialexportmanager).
     * Ideally, the input should be immediately serialized from [ASImportableAccount](https://developer.apple.com/documentation/authenticationservices/asimportableaccount).
     *
     * Each returned [`EncryptionContext`] carries the encrypted cipher along with the user it was
     * encrypted for and the id of the key it was wrapped under.
     * @param {string} payload
     * @returns {EncryptionContext[]}
     */
    import_cxf(payload) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(payload, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.exporterclient_import_cxf(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v2 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) ExporterClient.prototype[Symbol.dispose] = ExporterClient.prototype.free;

/**
 * Represents the type of a [FieldView].
 * @enum {0 | 1 | 2 | 3}
 */
export const FieldType = Object.freeze({
    /**
     * Text field
     */
    Text: 0, "0": "Text",
    /**
     * Hidden text field
     */
    Hidden: 1, "1": "Hidden",
    /**
     * Boolean field
     */
    Boolean: 2, "2": "Boolean",
    /**
     * Linked field
     */
    Linked: 3, "3": "Linked",
});

/**
 * Where the client should upload the encrypted file bytes after [`SendClient::create_file_send`].
 * @enum {0 | 1}
 */
export const FileUploadType = Object.freeze({
    /**
     * Upload directly to the Bitwarden server via `POST /sends/{id}/file/{file_id}`.
     */
    Direct: 0, "0": "Direct",
    /**
     * Upload to an Azure Blob Storage pre-signed URL.
     */
    Azure: 1, "1": "Azure",
});

/**
 * A client for inspecting and refreshing feature flags.
 */
export class FlagsClient {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        FlagsClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_flagsclient_free(ptr, 0);
    }
}
if (Symbol.dispose) FlagsClient.prototype[Symbol.dispose] = FlagsClient.prototype.free;

/**
 * WASM client for reading Flight Recorder logs.
 *
 * The underlying buffer is global (initialized in [`init_sdk`](crate::init_sdk)),
 * so this client is a stateless handle for WASM access.
 */
export class FlightRecorderClient {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        FlightRecorderClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_flightrecorderclient_free(ptr, 0);
    }
    /**
     * Create a new `FlightRecorderClient`.
     */
    constructor() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.flightrecorderclient___wasm_ts_new(retptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            FlightRecorderClientFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Get the number of events in this context's buffer without reading their contents.
     * @returns {number}
     */
    count() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.flightrecorderclient_count(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return r0 >>> 0;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Read the Flight Recorder events for this client.
     *
     * In a context with forwarding enabled, requests the collector's events and appends this
     * context's IPC events and events not yet sent. If the collector cannot be reached or does
     * not answer before `abort_signal` fires, or within 5 seconds without a signal, only this
     * context's events are returned. Elsewhere, reads the local buffer.
     * @param {AbortSignal | null} [abort_signal]
     * @returns {Promise<FlightRecorderEvent[]>}
     */
    read(abort_signal) {
        const ret = wasm.flightrecorderclient_read(this.__wbg_ptr, isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
        return takeObject(ret);
    }
    /**
     * Ingest a single TypeScript-originated log event into the global buffer,
     * honoring the configured level floor.
     *
     * `timestamp` is milliseconds since the Unix epoch, supplied by the caller
     * (`Date.now()`).
     * @param {number} timestamp
     * @param {LogLevel} level
     * @param {string} target
     * @param {string} message
     */
    write(timestamp, level, target, message) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val3 = +timestamp;
            const val4 = +level;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(target, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passStringToWasm0(message, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.flightrecorderclient_write(retptr, this.__wbg_ptr, val3, val4, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) FlightRecorderClient.prototype[Symbol.dispose] = FlightRecorderClient.prototype.free;

/**
 * Wrapper for folder specific functionality.
 */
export class FoldersClient {
    static __wrap(ptr) {
        const obj = Object.create(FoldersClient.prototype);
        obj.__wbg_ptr = ptr;
        FoldersClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        FoldersClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_foldersclient_free(ptr, 0);
    }
    /**
     * Create a new [Folder] and save it to the server.
     * @param {FolderAddEditRequest} request
     * @returns {Promise<FolderView>}
     */
    create(request) {
        const ret = wasm.foldersclient_create(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Decrypt a [Folder] to [FolderView].
     * @param {Folder} folder
     * @returns {FolderView}
     */
    decrypt(folder) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.foldersclient_decrypt(retptr, this.__wbg_ptr, addHeapObject(folder));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Decrypt a list of [Folder]s to a list of [FolderView]s.
     * @param {Folder[]} folders
     * @returns {FolderView[]}
     */
    decrypt_list(folders) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArrayJsValueToWasm0(folders, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.foldersclient_decrypt_list(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v2 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Edit the [Folder] and save it to the server.
     * @param {FolderId} folder_id
     * @param {FolderAddEditRequest} request
     * @returns {Promise<FolderView>}
     */
    edit(folder_id, request) {
        const ret = wasm.foldersclient_edit(this.__wbg_ptr, addHeapObject(folder_id), addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Encrypt a [FolderView] to a [Folder].
     * @param {FolderView} folder_view
     * @returns {Folder}
     */
    encrypt(folder_view) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.foldersclient_encrypt(retptr, this.__wbg_ptr, addHeapObject(folder_view));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Get a specific [crate::Folder] by its ID from state and decrypt it to a [FolderView].
     * @param {FolderId} folder_id
     * @returns {Promise<FolderView>}
     */
    get(folder_id) {
        const ret = wasm.foldersclient_get(this.__wbg_ptr, addHeapObject(folder_id));
        return takeObject(ret);
    }
    /**
     * Get all folders from state and decrypt them to a list of [FolderView].
     * @returns {Promise<FolderView[]>}
     */
    list() {
        const ret = wasm.foldersclient_list(this.__wbg_ptr);
        return takeObject(ret);
    }
}
if (Symbol.dispose) FoldersClient.prototype[Symbol.dispose] = FoldersClient.prototype.free;

export class GeneratorClient {
    static __wrap(ptr) {
        const obj = Object.create(GeneratorClient.prototype);
        obj.__wbg_ptr = ptr;
        GeneratorClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        GeneratorClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_generatorclient_free(ptr, 0);
    }
    /**
     * Generates a random passphrase.
     * A passphrase is a combination of random words separated by a character.
     * An example of passphrase is `correct horse battery staple`.
     *
     * The number of words and their case, the word separator, and the inclusion of
     * a number in the passphrase can be customized using the `input` parameter.
     *
     * # Examples
     *
     * ```
     * use bitwarden_core::Client;
     * use bitwarden_generators::{GeneratorClientsExt, PassphraseError, PassphraseGeneratorRequest};
     *
     * async fn test() -> Result<(), PassphraseError> {
     *     let input = PassphraseGeneratorRequest {
     *         num_words: 4,
     *         ..Default::default()
     *     };
     *     let passphrase = Client::new(None).generator().passphrase(input).unwrap();
     *     println!("{}", passphrase);
     *     Ok(())
     * }
     * ```
     * @param {PassphraseGeneratorRequest} input
     * @returns {string}
     */
    passphrase(input) {
        let deferred2_0;
        let deferred2_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.generatorclient_passphrase(retptr, this.__wbg_ptr, addHeapObject(input));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr1 = r0;
            var len1 = r1;
            if (r3) {
                ptr1 = 0; len1 = 0;
                throw takeObject(r2);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Generates a random password.
     *
     * The character sets and password length can be customized using the `input` parameter.
     *
     * # Examples
     *
     * ```
     * use bitwarden_core::Client;
     * use bitwarden_generators::{GeneratorClientsExt, PassphraseError, PasswordGeneratorRequest};
     *
     * async fn test() -> Result<(), PassphraseError> {
     *     let input = PasswordGeneratorRequest {
     *         lowercase: true,
     *         uppercase: true,
     *         numbers: true,
     *         length: 20,
     *         ..Default::default()
     *     };
     *     let password = Client::new(None).generator().password(input).unwrap();
     *     println!("{}", password);
     *     Ok(())
     * }
     * ```
     * @param {PasswordGeneratorRequest} input
     * @returns {string}
     */
    password(input) {
        let deferred2_0;
        let deferred2_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.generatorclient_password(retptr, this.__wbg_ptr, addHeapObject(input));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr1 = r0;
            var len1 = r1;
            if (r3) {
                ptr1 = 0; len1 = 0;
                throw takeObject(r2);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Parses an HTML `passwordrules` attribute string into a [`PasswordGeneratorRequest`].
     *
     * The returned request can be passed to [`GeneratorClient::password`] to produce a
     * password that satisfies the website's declared constraints.
     * @param {string} rules
     * @returns {PasswordGeneratorRequest}
     */
    password_rules(rules) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(rules, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.generatorclient_password_rules(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) GeneratorClient.prototype[Symbol.dispose] = GeneratorClient.prototype.free;

/**
 * @enum {400 | 401 | 402 | 403 | 404 | 405 | 406 | 407 | 408 | 409 | 410 | 411 | 412 | 413 | 414 | 415 | 416 | 417 | 418}
 */
export const IdentityLinkedIdType = Object.freeze({
    Title: 400, "400": "Title",
    MiddleName: 401, "401": "MiddleName",
    Address1: 402, "402": "Address1",
    Address2: 403, "403": "Address2",
    Address3: 404, "404": "Address3",
    City: 405, "405": "City",
    State: 406, "406": "State",
    PostalCode: 407, "407": "PostalCode",
    Country: 408, "408": "Country",
    Company: 409, "409": "Company",
    Email: 410, "410": "Email",
    Phone: 411, "411": "Phone",
    Ssn: 412, "412": "Ssn",
    Username: 413, "413": "Username",
    PassportNumber: 414, "414": "PassportNumber",
    LicenseNumber: 415, "415": "LicenseNumber",
    FirstName: 416, "416": "FirstName",
    LastName: 417, "417": "LastName",
    FullName: 418, "418": "FullName",
});

export class ImporterClient {
    static __wrap(ptr) {
        const obj = Object.create(ImporterClient.prototype);
        obj.__wbg_ptr = ptr;
        ImporterClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ImporterClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_importerclient_free(ptr, 0);
    }
    /**
     * Import a KeePass KDBX (`.kdbx`) database and submit it to the server.
     *
     * Parses and decrypts the raw `.kdbx` bytes (unlocked with the password and/or key file),
     * encrypts the entries for the user's personal vault or the given organization, and submits
     * them to the import endpoint. Returns the counts of what was imported. Inputs larger than
     * 10 MiB are rejected with `KdbxFileTooLarge`.
     * @param {Uint8Array | number[]} file
     * @param {string | null | undefined} password
     * @param {Uint8Array | number[] | null | undefined} key_file
     * @param {ImportOptions} options
     * @returns {Promise<ImportSummary>}
     */
    import_kdbx(file, password, key_file, options) {
        let ptr0, len0, ptr1, len1, ptr2, len2;
        try {
            ptr0 = passArray8ToWasm0(file, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = isLikeNone(password) ? 0 : passStringToWasm0(password, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
            ptr2 = isLikeNone(key_file) ? 0 : passArray8ToWasm0(key_file, wasm.__wbindgen_malloc);
            len2 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 1, 1); }
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.importerclient_import_kdbx(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2, addHeapObject(options));
        return takeObject(ret);
    }
    /**
     * The same import as [`ImporterClient::import_onepassword`], for JavaScript, which passes the
     * two-factor prompt as an object rather than a `&dyn` callback.
     * @param {Credentials} credentials
     * @param {OnePasswordTwoFactorUi} two_factor
     * @param {ImportOptions} options
     * @returns {Promise<OnePasswordImportSummary>}
     */
    import_onepassword(credentials, two_factor, options) {
        const ret = wasm.importerclient_import_onepassword(this.__wbg_ptr, addHeapObject(credentials), addHeapObject(two_factor), addHeapObject(options));
        return takeObject(ret);
    }
    /**
     * The same import as [`ImporterClient::import_onepassword_sso`], for JavaScript, which passes
     * the callbacks as objects rather than `&dyn` references.
     * @param {SsoCredentials} credentials
     * @param {OnePasswordSsoUi} ui
     * @param {ImportOptions} options
     * @returns {Promise<OnePasswordImportSummary>}
     */
    import_onepassword_sso(credentials, ui, options) {
        const ret = wasm.importerclient_import_onepassword_sso(this.__wbg_ptr, addHeapObject(credentials), addHeapObject(ui), addHeapObject(options));
        return takeObject(ret);
    }
    /**
     * Asks 1Password how the account signs in: with the password and Secret Key, with SSO, or
     * either. It needs only the email and the sign-in address, so the UI can call it first and
     * then ask for the password and Secret Key or start
     * [`ImporterClient::import_onepassword_sso`]. Fails with
     * [`ImportError::OnePasswordInvalidEmail`] when 1Password refuses the email as malformed.
     * @param {string} username
     * @param {SignInAddress} sign_in_address
     * @returns {Promise<SignInMethods>}
     */
    onepassword_sign_in_methods(username, sign_in_address) {
        const ptr0 = passStringToWasm0(username, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.importerclient_onepassword_sign_in_methods(this.__wbg_ptr, ptr0, len0, addHeapObject(sign_in_address));
        return takeObject(ret);
    }
    /**
     * The same as [`ImporterClient::open_onepassword_account`], for JavaScript, which passes the
     * two-factor prompt as an object rather than a `&dyn` callback.
     * @param {Credentials} credentials
     * @param {OnePasswordTwoFactorUi} two_factor
     * @returns {Promise<OnePasswordAccount>}
     */
    open_onepassword_account(credentials, two_factor) {
        const ret = wasm.importerclient_open_onepassword_account(this.__wbg_ptr, addHeapObject(credentials), addHeapObject(two_factor));
        return takeObject(ret);
    }
    /**
     * The same as [`ImporterClient::open_onepassword_account_sso`], for JavaScript, which passes
     * the callbacks as objects rather than `&dyn` references.
     * @param {SsoCredentials} credentials
     * @param {OnePasswordSsoUi} ui
     * @returns {Promise<OnePasswordAccount>}
     */
    open_onepassword_account_sso(credentials, ui) {
        const ret = wasm.importerclient_open_onepassword_account_sso(this.__wbg_ptr, addHeapObject(credentials), addHeapObject(ui));
        return takeObject(ret);
    }
    /**
     * Submits an account returned by [`ImporterClient::open_onepassword_account`] or
     * [`ImporterClient::open_onepassword_account_sso`] to the import endpoint.
     *
     * Encrypts the converted items for the user's personal vault or the organization in
     * `options`, drops the types it restricts, and returns the counts of what was imported. The
     * account is consumed: a failure here ends it, so the caller opens a new one to try again.
     * It must be called on a client that is signed in and unlocked.
     * @param {OnePasswordAccount} account
     * @param {ImportOptions} options
     * @returns {Promise<ImportSummary>}
     */
    submit_onepassword_account(account, options) {
        _assertClass(account, OnePasswordAccount);
        var ptr0 = account.__destroy_into_raw();
        const ret = wasm.importerclient_submit_onepassword_account(this.__wbg_ptr, ptr0, addHeapObject(options));
        return takeObject(ret);
    }
}
if (Symbol.dispose) ImporterClient.prototype[Symbol.dispose] = ImporterClient.prototype.free;

/**
 * An untyped IPC message received from another endpoint.
 */
export class IncomingMessage {
    static __wrap(ptr) {
        const obj = Object.create(IncomingMessage.prototype);
        obj.__wbg_ptr = ptr;
        IncomingMessageFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        IncomingMessageFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_incomingmessage_free(ptr, 0);
    }
    /**
     * Serialized payload bytes.
     * @returns {Uint8Array}
     */
    get payload() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.__wbg_get_incomingmessage_payload(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Optional topic used for routing/dispatch.
     * @returns {string | undefined}
     */
    get topic() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.__wbg_get_incomingmessage_topic(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            let v1;
            if (r0 !== 0) {
                v1 = getStringFromWasm0(r0, r1);
                wasm.__wbindgen_free(r0, r1 * 1, 1);
            }
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Create an incoming IPC message from raw payload bytes.
     * @param {Uint8Array | number[]} payload
     * @param {Endpoint} destination
     * @param {Source} source
     * @param {string | null} [topic]
     */
    constructor(payload, destination, source, topic) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(payload, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = isLikeNone(topic) ? 0 : passStringToWasm0(topic, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.incomingmessage___wasm_ts_new(retptr, ptr0, len0, addHeapObject(destination), addHeapObject(source), ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            IncomingMessageFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Destination endpoint that received this message.
     * @returns {Endpoint}
     */
    get destination() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.incomingmessage_destination(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Try to parse the payload as JSON.
     * @returns {any} The parsed JSON value, or undefined if the payload is not valid JSON.
     */
    parse_payload_as_json() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.incomingmessage_parse_payload_as_json(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Sets the destination endpoint that received this message.
     * @param {Endpoint} destination
     */
    set destination(destination) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.incomingmessage_set_set_destination(retptr, this.__wbg_ptr, addHeapObject(destination));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Sets the source that sent this message.
     * @param {Source} source
     */
    set source(source) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.incomingmessage_set_set_source(retptr, this.__wbg_ptr, addHeapObject(source));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Source that sent this message, with per-variant metadata.
     * @returns {Source}
     */
    get source() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.incomingmessage_source(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Serialized payload bytes.
     * @param {Uint8Array | number[]} arg0
     */
    set payload(arg0) {
        const ptr0 = passArray8ToWasm0(arg0, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_incomingmessage_payload(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * Optional topic used for routing/dispatch.
     * @param {string | null} [arg0]
     */
    set topic(arg0) {
        var ptr0 = isLikeNone(arg0) ? 0 : passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        var len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_incomingmessage_topic(this.__wbg_ptr, ptr0, len0);
    }
}
if (Symbol.dispose) IncomingMessage.prototype[Symbol.dispose] = IncomingMessage.prototype.free;

export class IntoUnderlyingByteSource {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        IntoUnderlyingByteSourceFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_intounderlyingbytesource_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    get autoAllocateChunkSize() {
        const ret = wasm.intounderlyingbytesource_autoAllocateChunkSize(this.__wbg_ptr);
        return ret >>> 0;
    }
    cancel() {
        const ptr = this.__destroy_into_raw();
        wasm.intounderlyingbytesource_cancel(ptr);
    }
    /**
     * @param {ReadableByteStreamController} controller
     * @returns {Promise<any>}
     */
    pull(controller) {
        const ret = wasm.intounderlyingbytesource_pull(this.__wbg_ptr, addHeapObject(controller));
        return takeObject(ret);
    }
    /**
     * @param {ReadableByteStreamController} controller
     */
    start(controller) {
        wasm.intounderlyingbytesource_start(this.__wbg_ptr, addHeapObject(controller));
    }
    /**
     * @returns {ReadableStreamType}
     */
    get type() {
        const ret = wasm.intounderlyingbytesource_type(this.__wbg_ptr);
        return __wbindgen_enum_ReadableStreamType[ret];
    }
}
if (Symbol.dispose) IntoUnderlyingByteSource.prototype[Symbol.dispose] = IntoUnderlyingByteSource.prototype.free;

export class IntoUnderlyingSink {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        IntoUnderlyingSinkFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_intounderlyingsink_free(ptr, 0);
    }
    /**
     * @param {any} reason
     * @returns {Promise<any>}
     */
    abort(reason) {
        const ptr = this.__destroy_into_raw();
        const ret = wasm.intounderlyingsink_abort(ptr, addHeapObject(reason));
        return takeObject(ret);
    }
    /**
     * @returns {Promise<any>}
     */
    close() {
        const ptr = this.__destroy_into_raw();
        const ret = wasm.intounderlyingsink_close(ptr);
        return takeObject(ret);
    }
    /**
     * @param {any} chunk
     * @returns {Promise<any>}
     */
    write(chunk) {
        const ret = wasm.intounderlyingsink_write(this.__wbg_ptr, addHeapObject(chunk));
        return takeObject(ret);
    }
}
if (Symbol.dispose) IntoUnderlyingSink.prototype[Symbol.dispose] = IntoUnderlyingSink.prototype.free;

export class IntoUnderlyingSource {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        IntoUnderlyingSourceFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_intounderlyingsource_free(ptr, 0);
    }
    cancel() {
        const ptr = this.__destroy_into_raw();
        wasm.intounderlyingsource_cancel(ptr);
    }
    /**
     * @param {ReadableStreamDefaultController} controller
     * @returns {Promise<any>}
     */
    pull(controller) {
        const ret = wasm.intounderlyingsource_pull(this.__wbg_ptr, addHeapObject(controller));
        return takeObject(ret);
    }
}
if (Symbol.dispose) IntoUnderlyingSource.prototype[Symbol.dispose] = IntoUnderlyingSource.prototype.free;

/**
 * Client for organization invite link administrative (organization-key) operations: creating,
 * refreshing, updating, deleting, and inspecting invite links. Returned views carry the recovered
 * invite secret in their URL fragment.
 */
export class InviteLinkAdminClient {
    static __wrap(ptr) {
        const obj = Object.create(InviteLinkAdminClient.prototype);
        obj.__wbg_ptr = ptr;
        InviteLinkAdminClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        InviteLinkAdminClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_invitelinkadminclient_free(ptr, 0);
    }
    /**
     * Creates a new organization invite link.
     *
     * # Security
     * Only the sealed invite is posted to the server; the invite secret is never sent. It is
     * only carried in the returned view's URL fragment.
     * @param {OrganizationId} organization_id
     * @param {string[]} allowed_domains
     * @param {boolean} supports_confirmation
     * @returns {Promise<OrganizationInviteLinkView>}
     */
    create(organization_id, allowed_domains, supports_confirmation) {
        const val2 = +supports_confirmation;
        const ptr0 = passArrayJsValueToWasm0(allowed_domains, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.invitelinkadminclient_create(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0, val2);
        return takeObject(ret);
    }
    /**
     * Delete an existing invite link.
     * @param {OrganizationId} organization_id
     * @returns {Promise<void>}
     */
    delete(organization_id) {
        const ret = wasm.invitelinkadminclient_delete(this.__wbg_ptr, addHeapObject(organization_id));
        return takeObject(ret);
    }
    /**
     * Get an existing invite link.
     * @param {OrganizationId} organization_id
     * @returns {Promise<OrganizationInviteLinkView | undefined>}
     */
    get(organization_id) {
        const ret = wasm.invitelinkadminclient_get(this.__wbg_ptr, addHeapObject(organization_id));
        return takeObject(ret);
    }
    /**
     * Refreshes an existing invite link.
     * This generates a new code and secret, invalidating any links already handed out.
     *
     * # Security
     * Only the sealed invite is posted to the server; the invite secret is never sent. It is
     * only carried in the returned view's URL fragment.
     * @param {OrganizationId} organization_id
     * @param {boolean} supports_confirmation
     * @returns {Promise<OrganizationInviteLinkView>}
     */
    refresh(organization_id, supports_confirmation) {
        const val1 = +supports_confirmation;
        const ret = wasm.invitelinkadminclient_refresh(this.__wbg_ptr, addHeapObject(organization_id), val1);
        return takeObject(ret);
    }
    /**
     * Updates the allowed domains for an existing organization invite link.
     * @param {OrganizationId} organization_id
     * @param {string[]} allowed_domains
     * @returns {Promise<OrganizationInviteLinkView>}
     */
    update_allowed_domains(organization_id, allowed_domains) {
        const ptr0 = passArrayJsValueToWasm0(allowed_domains, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.invitelinkadminclient_update_allowed_domains(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Updates whether an existing invite link supports confirmation.
     *
     * If supports_confirmation is true, users gain immediate access to the organization.
     * If supports_confirmation is false, admins need to confirm all new users.
     *
     * Does not break the URL of the existing invite link: enabling confirmation re-seals the
     * organization key under the invite's existing invite key; disabling it strips that envelope.
     * Either way the invite key, code, and secret are left untouched, so links already handed out
     * stay valid. Use [`InviteLinkAdminClient::refresh`] instead when the code and secret must be
     * rotated.
     *
     * # Security
     * Only the re-sealed invite is posted to the server; the invite secret is never sent.
     * @param {OrganizationId} organization_id
     * @param {boolean} supports_confirmation
     * @returns {Promise<OrganizationInviteLinkView>}
     */
    update_confirmation(organization_id, supports_confirmation) {
        const val1 = +supports_confirmation;
        const ret = wasm.invitelinkadminclient_update_confirmation(this.__wbg_ptr, addHeapObject(organization_id), val1);
        return takeObject(ret);
    }
}
if (Symbol.dispose) InviteLinkAdminClient.prototype[Symbol.dispose] = InviteLinkAdminClient.prototype.free;

/**
 * Client for organization invite link operations.
 *
 * This is a thin entry point that exposes two focused sub-clients: [`InviteLinkAdminClient`] (via
 * [`admin`](Self::admin)) for administrator CRUD operations, and [`InviteLinkUserClient`] (via
 * [`user`](Self::user)) for invitee flows.
 */
export class InviteLinkClient {
    static __wrap(ptr) {
        const obj = Object.create(InviteLinkClient.prototype);
        obj.__wbg_ptr = ptr;
        InviteLinkClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        InviteLinkClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_invitelinkclient_free(ptr, 0);
    }
    /**
     * Administrative (organization-key) invite link operations.
     * @returns {InviteLinkAdminClient}
     */
    admin() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.invitelinkclient_admin(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return InviteLinkAdminClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Invitee (user) invite link operations.
     * @returns {InviteLinkUserClient}
     */
    user() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.invitelinkclient_user(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return InviteLinkUserClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) InviteLinkClient.prototype[Symbol.dispose] = InviteLinkClient.prototype.free;

/**
 * Client for organization invite link invitee (user) operations: checking link status, validating
 * email eligibility, and accepting or self-confirming an invite.
 */
export class InviteLinkUserClient {
    static __wrap(ptr) {
        const obj = Object.create(InviteLinkUserClient.prototype);
        obj.__wbg_ptr = ptr;
        InviteLinkUserClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        InviteLinkUserClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_invitelinkuserclient_free(ptr, 0);
    }
    /**
     * Accepts an organization invite for the current user, optionally enrolling into account
     * recovery (when `enroll_into_account_recovery` is set) and — when the invite supports
     * confirmation — self-confirming.
     *
     * # Errors
     * Server-reported failures are mapped onto typed variants: a `404` from any of the acceptance
     * endpoints becomes [`AcceptInviteLinkError::LinkNotFound`], and a `400` or `422` validation
     * problem becomes the variant matching its error code (or
     * [`AcceptInviteLinkError::Unknown`], carrying the server's English description, for an
     * unrecognized code). Responses in the legacy error format carry no code and remain
     * [`AcceptInviteLinkError::Api`].
     * @param {OrganizationId} organization_id
     * @param {string} code
     * @param {string} invite_secret
     * @param {string} default_collection_name
     * @param {boolean} enroll_into_account_recovery
     * @returns {Promise<void>}
     */
    accept_and_optionally_confirm(organization_id, code, invite_secret, default_collection_name, enroll_into_account_recovery) {
        const val4 = +enroll_into_account_recovery;
        let ptr0, len0, ptr1, len1, ptr2, len2;
        try {
            ptr0 = passStringToWasm0(code, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passStringToWasm0(invite_secret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
            ptr2 = passStringToWasm0(default_collection_name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len2 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 1, 1); }
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.invitelinkuserclient_accept_and_optionally_confirm(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0, ptr1, len1, ptr2, len2, val4);
        return takeObject(ret);
    }
    /**
     * Retrieves the status of an invite link.
     * Used to verify basic availability before attempting to accept.
     * @param {OrganizationId} organization_id
     * @param {string} code
     * @returns {Promise<OrganizationInviteLinkStatusView>}
     */
    get_status(organization_id, code) {
        const ptr0 = passStringToWasm0(code, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.invitelinkuserclient_get_status(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Returns whether the given email address is in the allowed domains for an invite link.
     * @param {OrganizationId} organization_id
     * @param {string} code
     * @param {string} email
     * @returns {Promise<boolean>}
     */
    is_email_allowed(organization_id, code, email) {
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passStringToWasm0(code, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passStringToWasm0(email, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.invitelinkuserclient_is_email_allowed(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0, ptr1, len1);
        return takeObject(ret);
    }
}
if (Symbol.dispose) InviteLinkUserClient.prototype[Symbol.dispose] = InviteLinkUserClient.prototype.free;

/**
 * JavaScript wrapper around the IPC client. For more information, see the
 * [`IpcClient`] trait documentation.
 */
export class IpcClient {
    static __wrap(ptr) {
        const obj = Object.create(IpcClient.prototype);
        obj.__wbg_ptr = ptr;
        IpcClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        IpcClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_ipcclient_free(ptr, 0);
    }
    /**
     * @param {BroadcastGroup} group
     * @param {Uint8Array | number[]} payload
     * @param {string | null} [topic]
     * @returns {Promise<IpcEndpointSendResult[]>}
     */
    broadcast(group, payload, topic) {
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArray8ToWasm0(payload, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = isLikeNone(topic) ? 0 : passStringToWasm0(topic, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.ipcclient_broadcast(this.__wbg_ptr, addHeapObject(group), ptr0, len0, ptr1, len1);
        return takeObject(ret);
    }
    /**
     * @returns {boolean}
     */
    isRunning() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.ipcclient_isRunning(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return r0 !== 0;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Create a new `IpcClient` instance with a client-managed session repository for saving
     * sessions using State Provider.
     * @param {IpcCommunicationBackend} communication_provider
     * @param {IpcSessionRepository} session_repository
     * @returns {IpcClient}
     */
    static newWithClientManagedSessions(communication_provider, session_repository) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            _assertClass(communication_provider, IpcCommunicationBackend);
            wasm.ipcclient_newWithClientManagedSessions(retptr, communication_provider.__wbg_ptr, addHeapObject(session_repository));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return IpcClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Create a new `IpcClient` instance with an in-memory session repository for saving
     * sessions within the SDK.
     * @param {IpcCommunicationBackend} communication_provider
     * @returns {IpcClient}
     */
    static newWithSdkInMemorySessions(communication_provider) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            _assertClass(communication_provider, IpcCommunicationBackend);
            wasm.ipcclient_newWithSdkInMemorySessions(retptr, communication_provider.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return IpcClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {OutgoingMessage} message
     * @returns {Promise<void>}
     */
    send(message) {
        _assertClass(message, OutgoingMessage);
        var ptr0 = message.__destroy_into_raw();
        const ret = wasm.ipcclient_send(this.__wbg_ptr, ptr0);
        return takeObject(ret);
    }
    /**
     * @param {AbortSignal | null} [abort_signal]
     * @returns {Promise<void>}
     */
    start(abort_signal) {
        const ret = wasm.ipcclient_start(this.__wbg_ptr, isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
        return takeObject(ret);
    }
    /**
     * @returns {Promise<IpcClientSubscription>}
     */
    subscribe() {
        const ret = wasm.ipcclient_subscribe(this.__wbg_ptr);
        return takeObject(ret);
    }
}
if (Symbol.dispose) IpcClient.prototype[Symbol.dispose] = IpcClient.prototype.free;

/**
 * JavaScript wrapper around the IPC client subscription. For more information, see the
 * [IpcClientSubscription] documentation.
 */
export class IpcClientSubscription {
    static __wrap(ptr) {
        const obj = Object.create(IpcClientSubscription.prototype);
        obj.__wbg_ptr = ptr;
        IpcClientSubscriptionFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        IpcClientSubscriptionFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_ipcclientsubscription_free(ptr, 0);
    }
    /**
     * @param {AbortSignal | null} [abort_signal]
     * @returns {Promise<IncomingMessage>}
     */
    receive(abort_signal) {
        const ret = wasm.ipcclientsubscription_receive(this.__wbg_ptr, isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
        return takeObject(ret);
    }
}
if (Symbol.dispose) IpcClientSubscription.prototype[Symbol.dispose] = IpcClientSubscription.prototype.free;

/**
 * JavaScript implementation of the `CommunicationBackend` trait for IPC communication.
 */
export class IpcCommunicationBackend {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        IpcCommunicationBackendFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_ipccommunicationbackend_free(ptr, 0);
    }
    /**
     * Creates a new instance of the JavaScript communication backend.
     * @param {IpcCommunicationBackendSender} sender
     */
    constructor(sender) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.ipccommunicationbackend___wasm_ts_new(retptr, addHeapObject(sender));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            IpcCommunicationBackendFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Used by JavaScript to provide an incoming message to the IPC framework.
     * @param {IncomingMessage} message
     */
    receive(message) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            _assertClass(message, IncomingMessage);
            var ptr0 = message.__destroy_into_raw();
            wasm.ipccommunicationbackend_receive(retptr, this.__wbg_ptr, ptr0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) IpcCommunicationBackend.prototype[Symbol.dispose] = IpcCommunicationBackend.prototype.free;

/**
 * @enum {0 | 1 | 2 | 3 | 4}
 */
export const LogLevel = Object.freeze({
    Trace: 0, "0": "Trace",
    Debug: 1, "1": "Debug",
    Info: 2, "2": "Info",
    Warn: 3, "3": "Warn",
    Error: 4, "4": "Error",
});

/**
 * Client for authenticating Bitwarden users.
 *
 * Handles unauthenticated operations to obtain access tokens from the Identity API.
 * After successful authentication, use the returned tokens to create an authenticated core client.
 *
 * # Lifecycle
 *
 * 1. Create `LoginClient` via `AuthClient`
 * 2. Call login method
 * 3. Use returned tokens with authenticated core client
 *
 * # Password Login Example
 *
 * ```rust,no_run
 * # use bitwarden_auth::{AuthClient, login::login_via_password::PasswordLoginRequest};
 * # use bitwarden_auth::login::models::{LoginRequest, LoginDeviceRequest, LoginResponse};
 * # use bitwarden_core::{Client, DeviceType};
 * # async fn example(email: String, password: String) -> Result<(), Box<dyn std::error::Error>> {
 * // Create auth client
 * let client = Client::new(None);
 * let auth_client = AuthClient::new(client);
 *
 * // Create login client, sharing the same backing client
 * let login_client = auth_client.login();
 *
 * // Get user's KDF config
 * let prelogin = login_client.get_password_prelogin(email.clone()).await?;
 *
 * // Login with credentials
 * let response = login_client.login_via_password(PasswordLoginRequest {
 *     login_request: LoginRequest {
 *         client_id: "connector".to_string(),
 *         device: LoginDeviceRequest {
 *             device_type: DeviceType::SDK,
 *             device_identifier: "device-id".to_string(),
 *             device_name: "My Device".to_string(),
 *             device_push_token: None,
 *         },
 *     },
 *     email,
 *     password,
 *     prelogin_response: prelogin,
 * }).await?;
 *
 * // Use tokens from response for authenticated requests
 * match response {
 *     LoginResponse::Authenticated(success) => {
 *         let access_token = success.access_token;
 *         // Use access_token for authenticated requests
 *     }
 * }
 * # Ok(())
 * # }
 * ```
 */
export class LoginClient {
    static __wrap(ptr) {
        const obj = Object.create(LoginClient.prototype);
        obj.__wbg_ptr = ptr;
        LoginClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        LoginClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_loginclient_free(ptr, 0);
    }
    /**
     * Retrieves the data required before authenticating with a password.
     * This includes the user's KDF configuration needed to properly derive the master key.
     * @param {string} email
     * @returns {Promise<PasswordPreloginResponse>}
     */
    get_password_prelogin(email) {
        const ptr0 = passStringToWasm0(email, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.loginclient_get_password_prelogin(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Authenticates a user with a personal API key.
     *
     * Returns the access token and the user decryption options. Unlocking the account is left to
     * the caller.
     * @param {ApiKeyLoginRequest} request
     * @returns {Promise<LoginResponse>}
     */
    login_via_api_key(request) {
        const ret = wasm.loginclient_login_via_api_key(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Authenticates a user via email and master password.
     *
     * Derives the master password hash using KDF settings from prelogin, then sends
     * the authentication request to obtain access tokens and vault keys.
     * @param {PasswordLoginRequest} request
     * @returns {Promise<LoginResponse>}
     */
    login_via_password(request) {
        const ret = wasm.loginclient_login_via_password(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
}
if (Symbol.dispose) LoginClient.prototype[Symbol.dispose] = LoginClient.prototype.free;

/**
 * @enum {100 | 101}
 */
export const LoginLinkedIdType = Object.freeze({
    Username: 100, "100": "Username",
    Password: 101, "101": "Password",
});

/**
 * Handle to the host system's Unified Endpoint Management profile.
 *
 * The host application constructs one of these at boot and pushes profiles into it, and hands its
 * [`cell`](ManagedSettingsClient::cell) to
 * [`bitwarden_core::ClientBuilder::with_managed_profile`] so the SDK reads the same profile.
 * Clones share the underlying profile, so an update pushed through one clone is observed by all of
 * them.
 */
export class ManagedSettingsClient {
    static __wrap(ptr) {
        const obj = Object.create(ManagedSettingsClient.prototype);
        obj.__wbg_ptr = ptr;
        ManagedSettingsClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ManagedSettingsClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_managedsettingsclient_free(ptr, 0);
    }
    /**
     * Fresh handle with no active profile. The host should call this once at boot.
     */
    constructor() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.managedsettingsclient___wasm_ts_new(retptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            ManagedSettingsClientFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Raw JSON-encoded value for `key`, if a value is present.
     * @param {string} key
     * @returns {string | undefined}
     */
    get(key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.managedsettingsclient_get(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            let v2;
            if (r0 !== 0) {
                v2 = getStringFromWasm0(r0, r1);
                wasm.__wbindgen_free(r0, r1 * 1, 1);
            }
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Returns `true` if `key` is present in the active profile.
     * @param {string} key
     * @returns {boolean}
     */
    is_managed(key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.managedsettingsclient_is_managed(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return r0 !== 0;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Replace the active profile. Clear the profile with `None`.
     * @param {ManagementProfile | null} [profile]
     */
    update_profile(profile) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.managedsettingsclient_update_profile(retptr, this.__wbg_ptr, isLikeNone(profile) ? 0 : addHeapObject(profile));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) ManagedSettingsClient.prototype[Symbol.dispose] = ManagedSettingsClient.prototype.free;

/**
 * The method used to decrypt organization member data.
 * @enum {0 | 1 | 2}
 */
export const MemberDecryptionType = Object.freeze({
    /**
     * Decryption using the user's master password.
     */
    MasterPassword: 0, "0": "MasterPassword",
    /**
     * Decryption via Key Connector.
     */
    KeyConnector: 1, "1": "KeyConnector",
    /**
     * Decryption via Trusted Device Encryption.
     */
    TrustedDeviceEncryption: 2, "2": "TrustedDeviceEncryption",
});

/**
 * @enum {0 | 1}
 */
export const MlDsaError = Object.freeze({
    KeyParse: 0, "0": "KeyParse",
    KeySerialize: 1, "1": "KeySerialize",
});

/**
 * ML-DSA key pair made by [`PureCrypto::ml_dsa_generate`].
 */
export class MlDsaKeyPair {
    static __wrap(ptr) {
        const obj = Object.create(MlDsaKeyPair.prototype);
        obj.__wbg_ptr = ptr;
        MlDsaKeyPairFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        MlDsaKeyPairFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_mldsakeypair_free(ptr, 0);
    }
    /**
     * Returns the private key as PKCS#8 DER, seed-only form.
     * @returns {Uint8Array}
     */
    private_key() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.mldsakeypair_private_key(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Returns the raw 1312-byte public key.
     * @returns {Uint8Array}
     */
    public_key() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.mldsakeypair_public_key(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Returns the public key as `SubjectPublicKeyInfo` DER.
     * @returns {Uint8Array}
     */
    public_key_spki() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.mldsakeypair_public_key_spki(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) MlDsaKeyPair.prototype[Symbol.dispose] = MlDsaKeyPair.prototype.free;

/**
 * ML-DSA parameter set. <https://csrc.nist.gov/pubs/fips/204/final>
 * @enum {0 | 1 | 2}
 */
export const MlDsaParameterSet = Object.freeze({
    MlDsa44: 0, "0": "MlDsa44",
    MlDsa65: 1, "1": "MlDsa65",
    MlDsa87: 2, "2": "MlDsa87",
});

/**
 * A 1Password account that has been signed in to, downloaded, decrypted and converted, waiting for
 * the destination to be chosen.
 *
 * Returned by [`crate::ImporterClient::open_onepassword_account`] and its single sign-on
 * counterpart, and consumed by [`crate::ImporterClient::submit_onepassword_account`]. The vault
 * data stays inside the SDK: the accessors report only what could not be imported and how many
 * items of each type were converted.
 *
 * It holds no client and no 1Password session; signing in is finished when it is returned. The
 * converted items stay in memory until the account is submitted or released. In JavaScript, call
 * `free()` (or use `using`) on one that is not submitted.
 */
export class OnePasswordAccount {
    static __wrap(ptr) {
        const obj = Object.create(OnePasswordAccount.prototype);
        obj.__wbg_ptr = ptr;
        OnePasswordAccountFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        OnePasswordAccountFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_onepasswordaccount_free(ptr, 0);
    }
    /**
     * How many items of each Bitwarden type the account converted to, before any type a
     * destination restricts is dropped on submit.
     * @returns {CipherTypeCount[]}
     */
    item_counts() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.onepasswordaccount_item_counts(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Items that could not be read from the vaults that opened, with the reason for each.
     * @returns {SkippedItem[]}
     */
    skipped_items() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.onepasswordaccount_skipped_items(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Vaults the account could not open, with the reason for each.
     * @returns {SkippedVault[]}
     */
    skipped_vaults() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.onepasswordaccount_skipped_vaults(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) OnePasswordAccount.prototype[Symbol.dispose] = OnePasswordAccount.prototype.free;

/**
 * Client for managing the cryptographic state of the user's organizations.
 */
export class OrganizationCryptoManagementClient {
    static __wrap(ptr) {
        const obj = Object.create(OrganizationCryptoManagementClient.prototype);
        obj.__wbg_ptr = ptr;
        OrganizationCryptoManagementClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        OrganizationCryptoManagementClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_organizationcryptomanagementclient_free(ptr, 0);
    }
    /**
     * Makes the keys of a new organization: an organization key, encapsulated to the user's
     * public key, and a key pair whose private key is wrapped by the organization key.
     *
     * Returns [`MakeOrganizationKeysError::NotUnlocked`] when the client is locked.
     * @returns {Promise<MakeOrganizationKeysResponse>}
     */
    make_org_keys() {
        const ret = wasm.organizationcryptomanagementclient_make_org_keys(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Makes a key pair for an existing organization that has none. The private key is wrapped
     * by the organization's key.
     *
     * Returns [`MakeOrganizationKeysError::NoKey`] when the client does not hold the
     * organization's key.
     * @param {OrganizationId} organization_id
     * @returns {Promise<OrganizationKeyPair>}
     */
    make_org_keys_for_backfill(organization_id) {
        const ret = wasm.organizationcryptomanagementclient_make_org_keys_for_backfill(this.__wbg_ptr, addHeapObject(organization_id));
        return takeObject(ret);
    }
    /**
     * Records the key id of each organization key that the server does not have.
     *
     * A failure for one organization does not stop the others. Returns
     * [`OrganizationKeyIdBackfillError::Api`] when any organization failed. Makes no API calls
     * when no organization needs a backfill.
     *
     * Returns [`OrganizationKeyIdBackfillError::NotUnlocked`] when the client is locked.
     * @returns {Promise<void>}
     */
    organization_key_id_backfill() {
        const ret = wasm.organizationcryptomanagementclient_organization_key_id_backfill(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Returns the organizations whose key id the server does not have, and that this account can
     * record the key id for.
     *
     * Returns [`OrganizationKeyIdBackfillError::NotUnlocked`] when the client is locked.
     * @returns {Promise<OrganizationId[]>}
     */
    organization_key_ids_needing_backfill() {
        const ret = wasm.organizationcryptomanagementclient_organization_key_ids_needing_backfill(this.__wbg_ptr);
        return takeObject(ret);
    }
}
if (Symbol.dispose) OrganizationCryptoManagementClient.prototype[Symbol.dispose] = OrganizationCryptoManagementClient.prototype.free;

/**
 * Client for reading an organization's verified domains.
 */
export class OrganizationDomainsClient {
    static __wrap(ptr) {
        const obj = Object.create(OrganizationDomainsClient.prototype);
        obj.__wbg_ptr = ptr;
        OrganizationDomainsClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        OrganizationDomainsClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_organizationdomainsclient_free(ptr, 0);
    }
    /**
     * Returns the names of every domain the organization has claimed and verified, for example
     * `example.com`.
     *
     * Domains that have been claimed but not yet verified are excluded, since the organization has
     * not proven ownership of them.
     *
     * Requires the Manage Users or Manage SSO permission. Prefer this over the full domains
     * endpoint when the DNS verification token and verification job metadata are not needed: the
     * full endpoint requires Manage SSO, and calling it without that permission returns a 401
     * that clients treat as an invalid access token, logging the user out.
     * @param {OrganizationId} organization_id
     * @returns {Promise<string[]>}
     */
    get_verified_domains(organization_id) {
        const ret = wasm.organizationdomainsclient_get_verified_domains(this.__wbg_ptr, addHeapObject(organization_id));
        return takeObject(ret);
    }
}
if (Symbol.dispose) OrganizationDomainsClient.prototype[Symbol.dispose] = OrganizationDomainsClient.prototype.free;

/**
 * The membership status of a user within an organization.
 * @enum {-1 | 0 | 1 | 2 | 3}
 */
export const OrganizationUserStatusType = Object.freeze({
    /**
     * The user's access has been revoked. This may occur at any time from any other status.
     */
    Revoked: -1, "-1": "Revoked",
    /**
     * The user has been invited but has not yet accepted.
     */
    Invited: 0, "0": "Invited",
    /**
     * The user has accepted the invitation but has not yet been confirmed by an admin.
     */
    Accepted: 1, "1": "Accepted",
    /**
     * The user has been confirmed by an admin and has full access.
     */
    Confirmed: 2, "2": "Confirmed",
    /**
     * The user has been staged for provisioning but has not yet been invited.
     */
    Staged: 3, "3": "Staged",
});

/**
 * The role of a user within an organization.
 * @enum {0 | 1 | 2 | 4}
 */
export const OrganizationUserType = Object.freeze({
    /**
     * Full administrative control over the organization.
     */
    Owner: 0, "0": "Owner",
    /**
     * Administrative access with most management capabilities.
     */
    Admin: 1, "1": "Admin",
    /**
     * Standard organization member.
     */
    User: 2, "2": "User",
    /**
     * User with a customized set of permissions as indicated by [`Permissions`].
     */
    Custom: 4, "4": "Custom",
});

/**
 * Client for administering the members of an organization.
 */
export class OrganizationUsersManagementClient {
    static __wrap(ptr) {
        const obj = Object.create(OrganizationUsersManagementClient.prototype);
        obj.__wbg_ptr = ptr;
        OrganizationUsersManagementClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        OrganizationUsersManagementClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_organizationusersmanagementclient_free(ptr, 0);
    }
    /**
     * Accepts a direct invitation to join an organization.
     * @param {DirectOrganizationInvite} invite
     * @returns {Promise<void>}
     */
    accept_direct_invite(invite) {
        const ret = wasm.organizationusersmanagementclient_accept_direct_invite(this.__wbg_ptr, addHeapObject(invite));
        return takeObject(ret);
    }
    /**
     * Gives the given members access to Privileged Access Management.
     *
     * Returns an `Err` if the entire request fails. Otherwise returns `Ok` containing success or
     * failure information for each member.
     * @param {OrganizationId} organization_id
     * @param {OrganizationUserId[]} organization_user_ids
     * @returns {Promise<OrganizationUserBulkResponse[]>}
     */
    bulk_enable_pam(organization_id, organization_user_ids) {
        const ptr0 = passArrayJsValueToWasm0(organization_user_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.organizationusersmanagementclient_bulk_enable_pam(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Gives the given members access to Secrets Manager.
     *
     * Returns an `Err` if the entire request fails. Otherwise returns `Ok` containing success or
     * failure information for each member.
     * @param {OrganizationId} organization_id
     * @param {OrganizationUserId[]} organization_user_ids
     * @returns {Promise<OrganizationUserBulkResponse[]>}
     */
    bulk_enable_secrets_manager(organization_id, organization_user_ids) {
        const ptr0 = passArrayJsValueToWasm0(organization_user_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.organizationusersmanagementclient_bulk_enable_secrets_manager(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Re-sends the invitation email to the given invited members.
     *
     * Returns an `Err` if the entire request fails. Otherwise returns `Ok` containing success or
     * failure information for each member.
     * @param {OrganizationId} organization_id
     * @param {OrganizationUserId[]} organization_user_ids
     * @returns {Promise<OrganizationUserBulkResponse[]>}
     */
    bulk_reinvite(organization_id, organization_user_ids) {
        const ptr0 = passArrayJsValueToWasm0(organization_user_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.organizationusersmanagementclient_bulk_reinvite(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Re-sends the invitation email to a single invited member.
     * @param {OrganizationId} organization_id
     * @param {OrganizationUserId} organization_user_id
     * @returns {Promise<void>}
     */
    reinvite(organization_id, organization_user_id) {
        const ret = wasm.organizationusersmanagementclient_reinvite(this.__wbg_ptr, addHeapObject(organization_id), addHeapObject(organization_user_id));
        return takeObject(ret);
    }
    /**
     * Sends invites to the given staged members, promoting them to invited and consuming a seat.
     *
     * Returns an `Err` if the entire request fails. Otherwise returns `Ok` containing success or
     * failure information for each member.
     * @param {OrganizationId} organization_id
     * @param {OrganizationUserId[]} organization_user_ids
     * @returns {Promise<OrganizationUserBulkResponse[]>}
     */
    send_staged_invites(organization_id, organization_user_ids) {
        const ptr0 = passArrayJsValueToWasm0(organization_user_ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.organizationusersmanagementclient_send_staged_invites(this.__wbg_ptr, addHeapObject(organization_id), ptr0, len0);
        return takeObject(ret);
    }
}
if (Symbol.dispose) OrganizationUsersManagementClient.prototype[Symbol.dispose] = OrganizationUsersManagementClient.prototype.free;

/**
 * An untyped IPC message to be sent to another endpoint.
 */
export class OutgoingMessage {
    static __wrap(ptr) {
        const obj = Object.create(OutgoingMessage.prototype);
        obj.__wbg_ptr = ptr;
        OutgoingMessageFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    static __unwrap(jsValue) {
        if (!(jsValue instanceof OutgoingMessage)) {
            return 0;
        }
        return jsValue.__destroy_into_raw();
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        OutgoingMessageFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_outgoingmessage_free(ptr, 0);
    }
    /**
     * Serialized payload bytes.
     * @returns {Uint8Array}
     */
    get payload() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.__wbg_get_outgoingmessage_payload(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Optional topic used for routing/dispatch.
     * @returns {string | undefined}
     */
    get topic() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.__wbg_get_outgoingmessage_topic(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            let v1;
            if (r0 !== 0) {
                v1 = getStringFromWasm0(r0, r1);
                wasm.__wbindgen_free(r0, r1 * 1, 1);
            }
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Create an outgoing IPC message from raw payload bytes.
     * @param {Uint8Array | number[]} payload
     * @param {Endpoint} destination
     * @param {string | null} [topic]
     */
    constructor(payload, destination, topic) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(payload, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = isLikeNone(topic) ? 0 : passStringToWasm0(topic, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.outgoingmessage___wasm_ts_new(retptr, ptr0, len0, addHeapObject(destination), ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            OutgoingMessageFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Destination endpoint for this message.
     * @returns {Endpoint}
     */
    get destination() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.outgoingmessage_destination(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Create a new message and encode the payload as JSON.
     * @param {any} payload
     * @param {Endpoint} destination
     * @param {string | null} [topic]
     * @returns {OutgoingMessage}
     */
    static new_json_payload(payload, destination, topic) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            var ptr0 = isLikeNone(topic) ? 0 : passStringToWasm0(topic, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            var len0 = WASM_VECTOR_LEN;
            wasm.outgoingmessage_new_json_payload(retptr, addHeapObject(payload), addHeapObject(destination), ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return OutgoingMessage.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Sets the destination endpoint for this message.
     * @param {Endpoint} destination
     */
    set destination(destination) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.outgoingmessage_set_set_destination(retptr, this.__wbg_ptr, addHeapObject(destination));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Serialized payload bytes.
     * @param {Uint8Array | number[]} arg0
     */
    set payload(arg0) {
        const ptr0 = passArray8ToWasm0(arg0, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_outgoingmessage_payload(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * Optional topic used for routing/dispatch.
     * @param {string | null} [arg0]
     */
    set topic(arg0) {
        var ptr0 = isLikeNone(arg0) ? 0 : passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        var len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_outgoingmessage_topic(this.__wbg_ptr, ptr0, len0);
    }
}
if (Symbol.dispose) OutgoingMessage.prototype[Symbol.dispose] = OutgoingMessage.prototype.free;

/**
 * The main entry point for the Bitwarden SDK in WebAssembly environments
 */
export class PasswordManagerClient {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        PasswordManagerClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_passwordmanagerclient_free(ptr, 0);
    }
    /**
     * Initialize a new instance of the SDK client
     *
     * `managed_settings` is the host-owned handle onto the operating system's Unified Endpoint
     * Management profile. The client shares its profile, so profiles pushed after construction
     * are visible here. Pass a fresh `ManagedSettingsClient` where the host has no UEM source.
     * @param {any} token_provider
     * @param {ClientSettings | null | undefined} settings
     * @param {ManagedSettingsClient} managed_settings
     */
    constructor(token_provider, settings, managed_settings) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            _assertClass(managed_settings, ManagedSettingsClient);
            wasm.passwordmanagerclient___wasm_ts_new(retptr, addHeapObject(token_provider), isLikeNone(settings) ? 0 : addHeapObject(settings), managed_settings.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            PasswordManagerClientFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Account recovery operations of an organization's administrator.
     * @returns {AccountRecoveryAdministratorClient}
     */
    account_recovery_administrator() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_account_recovery_administrator(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return AccountRecoveryAdministratorClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Account recovery operations of the signed-in organization member.
     * @returns {AccountRecoveryMemberClient}
     */
    account_recovery_member() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_account_recovery_member(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return AccountRecoveryMemberClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Auth related operations.
     * @returns {AuthClient}
     */
    auth() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_auth(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return AuthClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Collection related operations.
     *
     * This is registered directly on the top-level client in addition to being nested under
     * [`vault`](Self::vault). Once consumers have migrated to this accessor, the nested one will
     * be removed.
     * @returns {CollectionsClient}
     */
    collections() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_collections(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return CollectionsClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Crypto related operations.
     * @returns {CryptoClient}
     */
    crypto() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_crypto(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return CryptoClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Crypto cipher suite operations.
     * @returns {CryptoCipherSuiteClient}
     */
    crypto_cipher_suite() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_crypto_cipher_suite(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return CryptoCipherSuiteClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Key management operations that run on every sync.
     * @returns {CryptoSyncHandlerClient}
     */
    crypto_sync_handler() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_crypto_sync_handler(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return CryptoSyncHandlerClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Test method, echoes back the input
     * @param {string} msg
     * @returns {string}
     */
    echo(msg) {
        let deferred3_0;
        let deferred3_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(msg, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.passwordmanagerclient_echo(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr2 = r0;
            var len2 = r1;
            if (r3) {
                ptr2 = 0; len2 = 0;
                throw takeObject(r2);
            }
            deferred3_0 = ptr2;
            deferred3_1 = len2;
            return getStringFromWasm0(ptr2, len2);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
        }
    }
    /**
     * Emergency access operations, performed as the grantee.
     * @returns {EmergencyAccessClient}
     */
    emergency_access() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_emergency_access(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return EmergencyAccessClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Background encrypted migrations of the account.
     * @returns {EncryptedMigratorClient}
     */
    encrypted_migrator() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_encrypted_migrator(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return EncryptedMigratorClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Exporter related operations.
     * @returns {ExporterClient}
     */
    exporters() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_exporters(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return ExporterClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Constructs a specific client for generating passwords and passphrases
     * @returns {GeneratorClient}
     */
    generator() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_generator(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return GeneratorClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Whether the client is in Gov Mode.
     * @returns {boolean}
     */
    gov_mode() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_gov_mode(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return r0 !== 0;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Test method, calls http endpoint
     * @param {string} url
     * @returns {Promise<string>}
     */
    http_get(url) {
        const ptr0 = passStringToWasm0(url, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.passwordmanagerclient_http_get(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Importer related operations.
     * @returns {ImporterClient}
     */
    importers() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_importers(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return ImporterClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Organization invite link operations.
     * @returns {InviteLinkClient}
     */
    invite_link() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_invite_link(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return InviteLinkClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Key management state bridge operations.
     * @returns {StateBridgeClient}
     */
    km_state_bridge() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_km_state_bridge(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return StateBridgeClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Administrator-enforced settings operations.
     * @returns {ManagedSettingsClient}
     */
    managed_settings() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_managed_settings(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return ManagedSettingsClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Operations that manage the cryptographic state of the user's organizations.
     * @returns {OrganizationCryptoManagementClient}
     */
    organization_crypto_management() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_organization_crypto_management(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return OrganizationCryptoManagementClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Organization verified domain operations.
     * @returns {OrganizationDomainsClient}
     */
    organization_domains() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_organization_domains(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return OrganizationDomainsClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Organization member administration operations.
     * @returns {OrganizationUsersManagementClient}
     */
    organization_users_management() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_organization_users_management(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return OrganizationUsersManagementClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Constructs a specific client for platform-specific functionality
     * @returns {PlatformClient}
     */
    platform() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_platform(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return PlatformClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Policy related operations.
     * @returns {PolicyClient}
     */
    policies() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_policies(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return PolicyClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Send sync handler operations.
     * @returns {SendSyncHandlerClient}
     */
    send_sync_handler() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_send_sync_handler(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return SendSyncHandlerClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Send related operations.
     * @returns {SendClient}
     */
    sends() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_sends(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return SendClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Test method, always throws an error
     * @param {string} msg
     */
    throw(msg) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(msg, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.passwordmanagerclient_throw(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Unlock related operations.
     * @returns {UnlockClient}
     */
    unlock() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_unlock(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return UnlockClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * User crypto management related operations.
     * @returns {UserCryptoManagementClient}
     */
    user_crypto_management() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_user_crypto_management(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return UserCryptoManagementClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Vault item related operations.
     * @returns {VaultClient}
     */
    vault() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_vault(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return VaultClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Returns the current SDK version
     * @returns {string}
     */
    version() {
        let deferred2_0;
        let deferred2_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.passwordmanagerclient_version(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr1 = r0;
            var len1 = r1;
            if (r3) {
                ptr1 = 0; len1 = 0;
                throw takeObject(r2);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
}
if (Symbol.dispose) PasswordManagerClient.prototype[Symbol.dispose] = PasswordManagerClient.prototype.free;

/**
 * Sub-client for configuring PIN unlock behavior.
 */
export class PinSettingsClient {
    static __wrap(ptr) {
        const obj = Object.create(PinSettingsClient.prototype);
        obj.__wbg_ptr = ptr;
        PinSettingsClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        PinSettingsClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_pinsettingsclient_free(ptr, 0);
    }
    /**
     * Returns the configured PIN lock type, if a PIN lock is set.
     * @returns {Promise<PinLockType | undefined>}
     */
    get_lock_type() {
        const ret = wasm.pinsettingsclient_get_lock_type(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Returns the currently configured PIN, if available.
     * @returns {Promise<string | undefined>}
     */
    get_pin() {
        const ret = wasm.pinsettingsclient_get_pin(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Returns the number of characters in the PIN, readable while locked, e.g. so the lock screen
     * can try the PIN as soon as it is fully typed. `None` when no PIN is set, or for a PIN set
     * before its length was stored that hasn't unlocked since.
     * @returns {Promise<number | undefined>}
     */
    get_pin_length() {
        const ret = wasm.pinsettingsclient_get_pin_length(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Returns the current status of PIN unlock
     * @returns {Promise<PinUnlockStatus>}
     */
    get_status() {
        const ret = wasm.pinsettingsclient_get_status(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Sets or updates the account PIN and stores the corresponding unlock state.
     *
     * The `lock_type` determines how PIN unlock behaves for this account.
     * Returns an error when the PIN-protected state cannot be persisted.
     * @param {string} pin
     * @param {PinLockType} lock_type
     * @returns {Promise<void>}
     */
    set_pin(pin, lock_type) {
        const ptr0 = passStringToWasm0(pin, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.pinsettingsclient_set_pin(this.__wbg_ptr, ptr0, len0, addHeapObject(lock_type));
        return takeObject(ret);
    }
    /**
     * Unenrolls from PIN-based unlock
     * @returns {Promise<void>}
     */
    unset_pin() {
        const ret = wasm.pinsettingsclient_unset_pin(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Validates whether `pin` matches the currently configured unlock PIN.
     * @param {string} pin
     * @returns {Promise<boolean>}
     */
    validate_pin(pin) {
        const ptr0 = passStringToWasm0(pin, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.pinsettingsclient_validate_pin(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
}
if (Symbol.dispose) PinSettingsClient.prototype[Symbol.dispose] = PinSettingsClient.prototype.free;

export class PlatformClient {
    static __wrap(ptr) {
        const obj = Object.create(PlatformClient.prototype);
        obj.__wbg_ptr = ptr;
        PlatformClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        PlatformClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_platformclient_free(ptr, 0);
    }
    /**
     * Load feature flags into the client
     * @param {FeatureFlags} flags
     * @returns {Promise<void>}
     */
    load_flags(flags) {
        const ret = wasm.platformclient_load_flags(this.__wbg_ptr, addHeapObject(flags));
        return takeObject(ret);
    }
    /**
     * @returns {StateClient}
     */
    state() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.platformclient_state(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return StateClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) PlatformClient.prototype[Symbol.dispose] = PlatformClient.prototype.free;

/**
 * Client for policy domain operations.
 *
 * Obtained via [`PoliciesClientExt::policies`] on a [`Client`].
 */
export class PolicyClient {
    static __wrap(ptr) {
        const obj = Object.create(PolicyClient.prototype);
        obj.__wbg_ptr = ptr;
        PolicyClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        PolicyClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_policyclient_free(ptr, 0);
    }
    /**
     * Filter policies of the given type for the current user.
     * @param {Policy[]} policies
     * @param {OrganizationUserPolicyContext[]} organization_user_policy_contexts
     * @param {PolicyType} policy_type
     * @returns {Policy[]}
     */
    filter_by_type(policies, organization_user_policy_contexts, policy_type) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val3 = +policy_type;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArrayJsValueToWasm0(policies, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArrayJsValueToWasm0(organization_user_policy_contexts, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { for (let i = 0; i < len1; i++) dropObject(getDataViewMemory0().getUint32(ptr1 + 4 * i, true)); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
                if (ptr0) { for (let i = 0; i < len0; i++) dropObject(getDataViewMemory0().getUint32(ptr0 + 4 * i, true)); wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
                throw e;
            }
            wasm.policyclient_filter_by_type(retptr, this.__wbg_ptr, ptr0, len0, ptr1, len1, val3);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v4 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v4;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Evaluate enforcement of the given policy type across all organizations,
     * returning type-erased decisions for the FFI boundary.
     *
     * Not yet intended for consumer use: exposed across the FFI boundary for
     * testing and iteration only. Use [`filter_by_type`](Self::filter_by_type) for now.
     * @param {PolicyType} policy_type
     * @param {Policy[]} policies
     * @param {OrganizationUserPolicyContext[]} organization_user_policy_contexts
     * @returns {PolicyDecisionErased[]}
     */
    get_all_enforced(policy_type, policies, organization_user_policy_contexts) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val3 = +policy_type;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArrayJsValueToWasm0(policies, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArrayJsValueToWasm0(organization_user_policy_contexts, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { for (let i = 0; i < len1; i++) dropObject(getDataViewMemory0().getUint32(ptr1 + 4 * i, true)); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
                if (ptr0) { for (let i = 0; i < len0; i++) dropObject(getDataViewMemory0().getUint32(ptr0 + 4 * i, true)); wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
                throw e;
            }
            wasm.policyclient_get_all_enforced(retptr, this.__wbg_ptr, val3, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v4 = getArrayJsValueFromWasm0(r0, r1);
            wasm.__wbindgen_free(r0, r1 * 4, 4);
            return v4;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Evaluate enforcement of the given policy type for a single organization,
     * returning a type-erased decision for the FFI boundary.
     *
     * Not yet intended for consumer use: exposed across the FFI boundary for
     * testing only. Use [`filter_by_type`](Self::filter_by_type) for now.
     * @param {PolicyType} policy_type
     * @param {OrganizationId} organization_id
     * @param {Policy[]} policies
     * @param {OrganizationUserPolicyContext[]} organization_user_policy_contexts
     * @returns {PolicyDecisionErased}
     */
    get_enforced(policy_type, organization_id, policies, organization_user_policy_contexts) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val3 = +policy_type;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArrayJsValueToWasm0(policies, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArrayJsValueToWasm0(organization_user_policy_contexts, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { for (let i = 0; i < len1; i++) dropObject(getDataViewMemory0().getUint32(ptr1 + 4 * i, true)); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
                if (ptr0) { for (let i = 0; i < len0; i++) dropObject(getDataViewMemory0().getUint32(ptr0 + 4 * i, true)); wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
                throw e;
            }
            wasm.policyclient_get_enforced(retptr, this.__wbg_ptr, val3, addHeapObject(organization_id), ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) PolicyClient.prototype[Symbol.dispose] = PolicyClient.prototype.free;

/**
 * The type of an organization policy.
 *
 * The integer value matches the server's wire format.
 * @enum {0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23}
 */
export const PolicyType = Object.freeze({
    /**
     * Requires members to have two-step login enabled on their account.
     */
    TwoFactorAuthentication: 0, "0": "TwoFactorAuthentication",
    /**
     * Sets minimum requirements for members' master passwords.
     */
    MasterPassword: 1, "1": "MasterPassword",
    /**
     * Sets minimum requirements for the password generator.
     */
    PasswordGenerator: 2, "2": "PasswordGenerator",
    /**
     * Restricts members to being part of a single organization.
     */
    SingleOrg: 3, "3": "SingleOrg",
    /**
     * Requires members to authenticate with single sign-on.
     */
    RequireSso: 4, "4": "RequireSso",
    /**
     * Forces newly added or cloned items to be owned by the organization rather than the
     * member's personal vault. Also enables My Items functionality.
     */
    OrganizationDataOwnership: 5, "5": "OrganizationDataOwnership",
    /**
     * Disables the ability to create and edit Bitwarden Sends.
     *
     * Superseded by [`SendControls`](Self::SendControls) when the
     * `pm-31885-send-controls` feature flag is active.
     */
    DisableSend: 6, "6": "DisableSend",
    /**
     * Sets restrictions or defaults for Bitwarden Sends.
     *
     * Superseded by [`SendControls`](Self::SendControls) when the
     * `pm-31885-send-controls` feature flag is active.
     */
    SendOptions: 7, "7": "SendOptions",
    /**
     * Allows administrators to recover member accounts.
     */
    ResetPassword: 8, "8": "ResetPassword",
    /**
     * Sets the maximum allowed vault timeout for members.
     */
    MaximumVaultTimeout: 9, "9": "MaximumVaultTimeout",
    /**
     * Disables members' ability to export their personal vault.
     */
    DisablePersonalVaultExport: 10, "10": "DisablePersonalVaultExport",
    /**
     * Activates autofill on page load in the browser extension.
     */
    ActivateAutofill: 11, "11": "ActivateAutofill",
    /**
     * Automatically logs members into apps using single sign-on.
     */
    AutomaticAppLogIn: 12, "12": "AutomaticAppLogIn",
    /**
     * Removes members' access to the free Bitwarden Families sponsorship benefit.
     */
    FreeFamiliesSponsorship: 13, "13": "FreeFamiliesSponsorship",
    /**
     * Prevents members from unlocking the app with a PIN.
     */
    RemoveUnlockWithPin: 14, "14": "RemoveUnlockWithPin",
    /**
     * Restricts the item types that members can create.
     */
    RestrictedItemTypes: 15, "15": "RestrictedItemTypes",
    /**
     * Sets the default URI match detection strategy for autofill.
     */
    UriMatchDefaults: 16, "16": "UriMatchDefaults",
    /**
     * Sets the default behavior for the autotype feature.
     */
    AutotypeDefaultSetting: 17, "17": "AutotypeDefaultSetting",
    /**
     * Automatically confirms invited users into the organization.
     */
    AutomaticUserConfirmation: 18, "18": "AutomaticUserConfirmation",
    /**
     * Blocks account creation for users with email addresses on claimed domains.
     */
    BlockClaimedDomainAccountCreation: 19, "19": "BlockClaimedDomainAccountCreation",
    /**
     * Displays an organization-configured banner message to members in their vault.
     */
    OrganizationUserNotification: 20, "20": "OrganizationUserNotification",
    /**
     * Configures Send-related behavior: disabling Sends, email visibility, access controls,
     * Send types, and deletion.
     *
     * Supersedes [`DisableSend`](Self::DisableSend) and [`SendOptions`](Self::SendOptions) when
     * the `pm-31885-send-controls` feature flag is active on the server.
     */
    SendControls: 21, "21": "SendControls",
    /**
     * Enables the Fill Assist targeting-rules autofill engine as the default for members who
     * have not explicitly set their Fill Assist preference, and optionally overrides the default
     * rules feed URL.
     */
    FillAssist: 22, "22": "FillAssist",
    /**
     * Enables AutoType GA policy for members who have not explicitly set their AutoType GA
     * preference.
     */
    AutotypeGaPolicy: 23, "23": "AutotypeGaPolicy",
});

/**
 * The subscription tier of an organization.
 * @enum {0 | 1 | 2 | 3 | 4}
 */
export const ProductTierType = Object.freeze({
    /**
     * Free tier with limited features.
     */
    Free: 0, "0": "Free",
    /**
     * Families plan for personal use.
     */
    Families: 1, "1": "Families",
    /**
     * Teams plan for small organizations.
     */
    Teams: 2, "2": "Teams",
    /**
     * Enterprise plan with full features.
     */
    Enterprise: 3, "3": "Enterprise",
    /**
     * Starter tier for small teams.
     */
    TeamsStarter: 4, "4": "TeamsStarter",
});

/**
 * The type of provider.
 * @enum {0 | 1 | 2}
 */
export const ProviderType = Object.freeze({
    /**
     * Managed Service Provider - sells and manages its clients' Bitwarden organizations.
     */
    Msp: 0, "0": "Msp",
    /**
     * Reseller partner - sells Bitwarden to its clients but does not have any administrative
     * access.
     */
    Reseller: 1, "1": "Reseller",
    /**
     * Business unit provider - used to manage multiple organizations which form part of a single
     * large enterprise.
     */
    BusinessUnit: 2, "2": "BusinessUnit",
});

/**
 * Public key encryption scheme a key pair is generated for.
 * @enum {0 | 1}
 */
export const PublicKeyEncryptionAlgorithm = Object.freeze({
    /**
     * RSA-2048 with OAEP padding and SHA-1 hashing.
     */
    RsaOaepSha1: 0, "0": "RsaOaepSha1",
    /**
     * id-MLKEM1024-ECDH-P384-SHA3-256 composite KEM.
     */
    MlKem1024EcdhP384: 1, "1": "MlKem1024EcdhP384",
});

/**
 * This module represents a stopgap solution to provide access to primitive crypto functions for JS
 * clients. It is not intended to be used outside of the JS clients and this pattern should not be
 * proliferated. It is necessary because we want to use SDK crypto prior to the SDK being fully
 * responsible for state and keys.
 */
export class PureCrypto {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        PureCryptoFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_purecrypto_free(ptr, 0);
    }
    /**
     * Returns the fingerprint a user compares to verify that `public_key` belongs to
     * `fingerprint_material`'s owner.
     * @param {string} fingerprint_material
     * @param {Uint8Array | number[]} public_key
     * @returns {Fingerprint}
     */
    static calculate_fingerprint(fingerprint_material, public_key) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(fingerprint_material, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(public_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_calculate_fingerprint(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
    /**
     * Decapsulates (decrypts) a symmetric key using a decapsulation (private) key in PKCS8 DER
     * or COSE_Key format. Note: This is unsigned, so the sender's authenticity cannot be
     * verified by the recipient.
     * @param {string} encapsulated_key
     * @param {Uint8Array | number[]} decapsulation_key
     * @param {UnsignedSharedKeyNamespace} namespace
     * @returns {SymmetricKey}
     */
    static decapsulate_key_unsigned(encapsulated_key, decapsulation_key, namespace) {
        let deferred5_0;
        let deferred5_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val3 = +namespace;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(encapsulated_key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(decapsulation_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_decapsulate_key_unsigned(retptr, ptr0, len0, ptr1, len1, val3);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr4 = r0;
            var len4 = r1;
            if (r3) {
                ptr4 = 0; len4 = 0;
                throw takeObject(r2);
            }
            deferred5_0 = ptr4;
            deferred5_1 = len4;
            return getStringFromWasm0(ptr4, len4);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
        }
    }
    /**
     * @param {string} encrypted_user_key
     * @param {string} master_password
     * @param {string} email
     * @param {Kdf} kdf
     * @returns {Uint8Array}
     */
    static decrypt_user_key_with_master_password(encrypted_user_key, master_password, email, kdf) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1, ptr2, len2;
            try {
                ptr0 = passStringToWasm0(encrypted_user_key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passStringToWasm0(master_password, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len1 = WASM_VECTOR_LEN;
                ptr2 = passStringToWasm0(email, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len2 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 1, 1); }
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_decrypt_user_key_with_master_password(retptr, ptr0, len0, ptr1, len1, ptr2, len2, addHeapObject(kdf));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v4 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v4;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Derive output of the KDF for a [bitwarden_crypto::Kdf] configuration.
     * @param {Uint8Array | number[]} password
     * @param {Uint8Array | number[]} salt
     * @param {Kdf} kdf
     * @returns {Uint8Array}
     */
    static derive_kdf_material(password, salt, kdf) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(password, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(salt, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_derive_kdf_material(retptr, ptr0, len0, ptr1, len1, addHeapObject(kdf));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Given a decapsulation (private) key in PKCS8 DER or COSE_Key format, returns the matching
     * encapsulation (public) key in SPKI DER or COSE_Key format.
     * HAZMAT WARNING: Do not use outside of implementing cryptofunctionservice
     * @param {Uint8Array | number[]} decapsulation_key
     * @returns {Uint8Array}
     */
    static derive_public_key_encryption_public_key(decapsulation_key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArray8ToWasm0(decapsulation_key, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.purecrypto_derive_public_key_encryption_public_key(retptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v2 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Encapsulates (encrypts) a symmetric key to an encapsulation (public) key. Note: This is
     * unsigned, so the sender's authenticity cannot be verified by the recipient.
     * @param {string} shared_key
     * @param {string} encapsulation_key
     * @param {UnsignedSharedKeyNamespace} namespace
     * @returns {UnsignedSharedKey}
     */
    static encapsulate_key_unsigned(shared_key, encapsulation_key, namespace) {
        let deferred5_0;
        let deferred5_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val3 = +namespace;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(shared_key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passStringToWasm0(encapsulation_key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_encapsulate_key_unsigned(retptr, ptr0, len0, ptr1, len1, val3);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr4 = r0;
            var len4 = r1;
            if (r3) {
                ptr4 = 0; len4 = 0;
                throw takeObject(r2);
            }
            deferred5_0 = ptr4;
            deferred5_1 = len4;
            return getStringFromWasm0(ptr4, len4);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
        }
    }
    /**
     * @param {Uint8Array | number[]} user_key
     * @param {string} master_password
     * @param {string} email
     * @param {Kdf} kdf
     * @returns {string}
     */
    static encrypt_user_key_with_master_password(user_key, master_password, email, kdf) {
        let deferred5_0;
        let deferred5_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1, ptr2, len2;
            try {
                ptr0 = passArray8ToWasm0(user_key, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passStringToWasm0(master_password, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len1 = WASM_VECTOR_LEN;
                ptr2 = passStringToWasm0(email, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len2 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 1, 1); }
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_encrypt_user_key_with_master_password(retptr, ptr0, len0, ptr1, len1, ptr2, len2, addHeapObject(kdf));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr4 = r0;
            var len4 = r1;
            if (r3) {
                ptr4 = 0; len4 = 0;
                throw takeObject(r2);
            }
            deferred5_0 = ptr4;
            deferred5_1 = len4;
            return getStringFromWasm0(ptr4, len4);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
        }
    }
    /**
     * @returns {SymmetricKey}
     */
    static make_aes256_cbc_hmac_key() {
        let deferred2_0;
        let deferred2_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.purecrypto_make_aes256_cbc_hmac_key(retptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr1 = r0;
            var len1 = r1;
            if (r3) {
                ptr1 = 0; len1 = 0;
                throw takeObject(r2);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Generates a key pair for `algorithm` and returns its private key in PKCS8 DER (RSA) or
     * COSE_Key (composite ML-KEM) format.
     * Pair it with [`PureCrypto::derive_public_key_encryption_public_key`] to get the matching
     * public key.
     * HAZMAT WARNING: Do not use outside of implementing cryptofunctionservice
     * @param {PublicKeyEncryptionAlgorithm} algorithm
     * @returns {Uint8Array}
     */
    static make_public_key_encryption_private_key(algorithm) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.purecrypto_make_public_key_encryption_private_key(retptr, algorithm);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @returns {Uint8Array}
     */
    static make_user_key_aes256_cbc_hmac() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.purecrypto_make_user_key_aes256_cbc_hmac(retptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Generates an ML-DSA key pair.
     * TEMPORARY: ML-DSA passkeys until the SDK owns FIDO2 on web.
     * HAZMAT WARNING: Do not use outside of the FIDO2 authenticator.
     * @param {MlDsaParameterSet} parameter_set
     * @returns {MlDsaKeyPair}
     */
    static ml_dsa_generate(parameter_set) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.purecrypto_ml_dsa_generate(retptr, parameter_set);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return MlDsaKeyPair.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Signs `message` with an ML-DSA-44, ML-DSA-65, ML-DSA-87 PKCS#8 private key and an empty
     * context. Returns the raw signature.
     * TEMPORARY: ML-DSA passkeys until the SDK owns FIDO2 on web.
     * HAZMAT WARNING: Do not use outside of the FIDO2 authenticator.
     * @param {Uint8Array | number[]} private_key
     * @param {Uint8Array | number[]} message
     * @returns {Uint8Array}
     */
    static ml_dsa_sign(private_key, message) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(private_key, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(message, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_ml_dsa_sign(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Generates a new v4 UUID using a cryptographically secure random number generator
     * @returns {string}
     */
    static new_guid() {
        let deferred2_0;
        let deferred2_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.purecrypto_new_guid(retptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr1 = r0;
            var len1 = r1;
            if (r3) {
                ptr1 = 0; len1 = 0;
                throw takeObject(r2);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Generates a cryptographically secure random number between the given min and max
     * (inclusive).
     * @param {number} min
     * @param {number} max
     * @returns {number}
     */
    static random_number(min, max) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.purecrypto_random_number(retptr, min, max);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return r0 >>> 0;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Decrypts data using RSAES-OAEP with SHA-1
     * HAZMAT WARNING: Do not use outside of implementing cryptofunctionservice
     * @param {Uint8Array | number[]} encrypted_data
     * @param {Uint8Array | number[]} private_key
     * @returns {Uint8Array}
     */
    static rsa_decrypt_data(encrypted_data, private_key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(encrypted_data, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(private_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_rsa_decrypt_data(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Encrypts data using RSAES-OAEP with SHA-1
     * HAZMAT WARNING: Do not use outside of implementing cryptofunctionservice
     * @param {Uint8Array | number[]} plain_data
     * @param {Uint8Array | number[]} public_key
     * @returns {Uint8Array}
     */
    static rsa_encrypt_data(plain_data, public_key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(plain_data, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(public_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_rsa_encrypt_data(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * DEPRECATED: Use `symmetric_decrypt_filedata` instead.
     * Cleanup ticket: <https://bitwarden.atlassian.net/browse/PM-21247>
     * @param {Uint8Array | number[]} enc_bytes
     * @param {Uint8Array | number[]} key
     * @returns {Uint8Array}
     */
    static symmetric_decrypt_array_buffer(enc_bytes, key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(enc_bytes, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_symmetric_decrypt_array_buffer(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * DEPRECATED: Use `symmetric_decrypt_string` instead.
     * Cleanup ticket: <https://bitwarden.atlassian.net/browse/PM-21247>
     * @param {string} enc_string
     * @param {Uint8Array | number[]} key
     * @returns {string}
     */
    static symmetric_decrypt(enc_string, key) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(enc_string, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_symmetric_decrypt(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
    /**
     * @param {string} enc_string
     * @param {Uint8Array | number[]} key
     * @returns {Uint8Array}
     */
    static symmetric_decrypt_bytes(enc_string, key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(enc_string, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_symmetric_decrypt_bytes(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {Uint8Array | number[]} enc_bytes
     * @param {Uint8Array | number[]} key
     * @returns {Uint8Array}
     */
    static symmetric_decrypt_filedata(enc_bytes, key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(enc_bytes, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_symmetric_decrypt_filedata(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {string} enc_string
     * @param {Uint8Array | number[]} key
     * @returns {string}
     */
    static symmetric_decrypt_string(enc_string, key) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(enc_string, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_symmetric_decrypt_string(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
    /**
     * DEPRECATED: Only used by send keys
     * @param {Uint8Array | number[]} plain
     * @param {Uint8Array | number[]} key
     * @returns {string}
     */
    static symmetric_encrypt_bytes(plain, key) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(plain, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_symmetric_encrypt_bytes(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
    /**
     * @param {Uint8Array | number[]} plain
     * @param {Uint8Array | number[]} key
     * @returns {Uint8Array}
     */
    static symmetric_encrypt_filedata(plain, key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(plain, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_symmetric_encrypt_filedata(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @param {string} plain
     * @param {Uint8Array | number[]} key
     * @returns {string}
     */
    static symmetric_encrypt_string(plain, key) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(plain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_symmetric_encrypt_string(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
    /**
     * Unwraps (decrypts) a wrapped PKCS8 DER encoded decapsulation (private) key using a symmetric
     * wrapping key.
     * @param {string} wrapped_key
     * @param {Uint8Array | number[]} wrapping_key
     * @returns {Uint8Array}
     */
    static unwrap_public_key_encryption_private_key(wrapped_key, wrapping_key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(wrapped_key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(wrapping_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_unwrap_public_key_encryption_private_key(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Unwraps (decrypts) a wrapped SPKI DER encoded encapsulation (public) key using a symmetric
     * wrapping key.
     * @param {string} wrapped_key
     * @param {Uint8Array | number[]} wrapping_key
     * @returns {Uint8Array}
     */
    static unwrap_public_key_encryption_public_key(wrapped_key, wrapping_key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(wrapped_key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(wrapping_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_unwrap_public_key_encryption_public_key(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Unwraps (decrypts) a wrapped symmetric key using a symmetric wrapping key, returning the
     * unwrapped key as a serialized byte array.
     * @param {string} wrapped_key
     * @param {Uint8Array | number[]} wrapping_key
     * @returns {Uint8Array}
     */
    static unwrap_symmetric_key(wrapped_key, wrapping_key) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(wrapped_key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(wrapping_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_unwrap_symmetric_key(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Wraps (encrypts) a PKCS8 DER encoded decapsulation (private) key using a symmetric wrapping
     * key,
     * @param {Uint8Array | number[]} decapsulation_key
     * @param {Uint8Array | number[]} wrapping_key
     * @returns {string}
     */
    static wrap_public_key_encryption_private_key(decapsulation_key, wrapping_key) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(decapsulation_key, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(wrapping_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_wrap_public_key_encryption_private_key(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
    /**
     * Wraps (encrypts) an SPKI DER encoded encapsulation (public) key using a symmetric wrapping
     * key. Note: Usually, a public key is - by definition - public, so this should not be
     * used. The specific use-case for this function is to enable rotateable key sets, where
     * the "public key" is not public, with the intent of preventing the server from being able
     * to overwrite the user key unlocked by the rotateable keyset.
     * @param {Uint8Array | number[]} encapsulation_key
     * @param {Uint8Array | number[]} wrapping_key
     * @returns {string}
     */
    static wrap_public_key_encryption_public_key(encapsulation_key, wrapping_key) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(encapsulation_key, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(wrapping_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_wrap_public_key_encryption_public_key(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
    /**
     * Wraps (encrypts) a symmetric key using a symmetric wrapping key, returning the wrapped key
     * as an EncString.
     * @param {Uint8Array | number[]} key_to_be_wrapped
     * @param {Uint8Array | number[]} wrapping_key
     * @returns {string}
     */
    static wrap_symmetric_key(key_to_be_wrapped, wrapping_key) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passArray8ToWasm0(key_to_be_wrapped, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(wrapping_key, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.purecrypto_wrap_symmetric_key(retptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
}
if (Symbol.dispose) PureCrypto.prototype[Symbol.dispose] = PureCrypto.prototype.free;

/**
 * Client for initializing a user account.
 */
export class RegistrationClient {
    static __wrap(ptr) {
        const obj = Object.create(RegistrationClient.prototype);
        obj.__wbg_ptr = ptr;
        RegistrationClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        RegistrationClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_registrationclient_free(ptr, 0);
    }
    /**
     * Initializes a new cryptographic state for a user and posts it to the server;
     * enrolls the user to master password unlock.
     * @param {JitMasterPasswordRegistrationRequest} request
     * @returns {Promise<JitMasterPasswordRegistrationResponse>}
     */
    post_keys_for_jit_password_registration(request) {
        const ret = wasm.registrationclient_post_keys_for_jit_password_registration(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Initializes a new cryptographic state for a user and posts it to the server; enrolls the
     * user to key connector unlock.
     *
     * `accept_organization_invite` controls whether the server moves the organization
     * membership from Invited to Accepted. Send `false` for open-invite links so the membership
     * stays Invited for later Admin Console checks. Defaults to `true` when not set. Only used
     * when the `pm-34429-invite-link-auto-confirm` flag is on.
     * @param {string} key_connector_url
     * @param {string} sso_org_identifier
     * @param {boolean | null} [accept_organization_invite]
     * @returns {Promise<KeyConnectorRegistrationResult>}
     */
    post_keys_for_key_connector_registration(key_connector_url, sso_org_identifier, accept_organization_invite) {
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passStringToWasm0(key_connector_url, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passStringToWasm0(sso_org_identifier, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.registrationclient_post_keys_for_key_connector_registration(this.__wbg_ptr, ptr0, len0, ptr1, len1, isLikeNone(accept_organization_invite) ? 0xFFFFFF : accept_organization_invite ? 1 : 0);
        return takeObject(ret);
    }
    /**
     * Initializes a new cryptographic state for a user and posts it to the server; enrolls in
     * admin password reset and finally enrolls the user to TDE unlock.
     * @param {TdeRegistrationRequest} request
     * @returns {Promise<TdeRegistrationResponse>}
     */
    post_keys_for_tde_registration(request) {
        const ret = wasm.registrationclient_post_keys_for_tde_registration(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Initializes new password-based cryptographic state for a user
     * and posts the state to the server
     * @param {UserMasterPasswordRegistrationRequest} request
     * @returns {Promise<UserMasterPasswordRegistrationResponse>}
     */
    post_keys_for_user_password_registration(request) {
        const ret = wasm.registrationclient_post_keys_for_user_password_registration(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Seals an [`OpenOrgInvite`] into a [`SealedOpenOrgInvite`]. The returned
     * `sealed_data` is safe to place on the verification-email link; the returned
     * `high_entropy_secret` must stay client-side.
     * @param {OpenOrgInvite} input
     * @returns {SealedOpenOrgInvite}
     */
    seal_open_org_invite_data(input) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.registrationclient_seal_open_org_invite_data(retptr, this.__wbg_ptr, addHeapObject(input));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Unseals a [`SealedOpenOrgInvite`] back into an [`OpenOrgInvite`]. Returns
     * [`RegistrationError::Crypto`] if the paired secret does not match the sealed payload or
     * the payload has been tampered with.
     * @param {SealedOpenOrgInvite} sealed
     * @returns {OpenOrgInvite}
     */
    unseal_open_org_invite_data(sealed) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.registrationclient_unseal_open_org_invite_data(retptr, this.__wbg_ptr, addHeapObject(sealed));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) RegistrationClient.prototype[Symbol.dispose] = RegistrationClient.prototype.free;

/**
 * @enum {0 | 1 | 2 | 3}
 */
export const RsaError = Object.freeze({
    Decryption: 0, "0": "Decryption",
    Encryption: 1, "1": "Encryption",
    KeyParse: 2, "2": "KeyParse",
    KeySerialize: 3, "3": "KeySerialize",
});

/**
 * Client exposing random-number generation to cross-platform bindings.
 */
export class SdkRandomNumberClient {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SdkRandomNumberClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_sdkrandomnumberclient_free(ptr, 0);
    }
    /**
     * Construct a new client.
     */
    constructor() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.sdkrandomnumberclient___wasm_ts_new(retptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            SdkRandomNumberClientFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Generate `len` cryptographically-secure random bytes.
     *
     * Returns [`GenBytesError::TooManyBytes`] if `len` exceeds 1 KiB. If you want over 1KiB of
     * randomness, please reconsider your design.
     * @param {number} len
     * @returns {Uint8Array}
     */
    gen_bytes(len) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.sdkrandomnumberclient_gen_bytes(retptr, this.__wbg_ptr, len);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Generate a cryptographically-secure random number in the range `[min, max]` (inclusive).
     *
     * Returns [`GenRangeError::InvalidRange`] if `min > max`.
     * @param {number} min
     * @param {number} max
     * @returns {number}
     */
    gen_range(min, max) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.sdkrandomnumberclient_gen_range(retptr, this.__wbg_ptr, min, max);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return r0 >>> 0;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Generate a random v4 UUID, sampled from a CRNG
     *
     * This has 122 random bits of entropy.
     * @returns {string}
     */
    gen_uuid() {
        let deferred2_0;
        let deferred2_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.sdkrandomnumberclient_gen_uuid(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr1 = r0;
            var len1 = r1;
            if (r3) {
                ptr1 = 0; len1 = 0;
                throw takeObject(r2);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
}
if (Symbol.dispose) SdkRandomNumberClient.prototype[Symbol.dispose] = SdkRandomNumberClient.prototype.free;

/**
 * @enum {0}
 */
export const SecureNoteType = Object.freeze({
    Generic: 0, "0": "Generic",
});

/**
 * The `SendAccessClient` is used to interact with the Bitwarden API to get send access tokens.
 */
export class SendAccessClient {
    static __wrap(ptr) {
        const obj = Object.create(SendAccessClient.prototype);
        obj.__wbg_ptr = ptr;
        SendAccessClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SendAccessClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_sendaccessclient_free(ptr, 0);
    }
    /**
     * Requests a new send access token.
     * @param {SendAccessTokenRequest} request
     * @returns {Promise<SendAccessTokenResponse>}
     */
    request_send_access_token(request) {
        const ret = wasm.sendaccessclient_request_send_access_token(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
}
if (Symbol.dispose) SendAccessClient.prototype[Symbol.dispose] = SendAccessClient.prototype.free;

export class SendClient {
    static __wrap(ptr) {
        const obj = Object.create(SendClient.prototype);
        obj.__wbg_ptr = ptr;
        SendClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SendClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_sendclient_free(ptr, 0);
    }
    /**
     * Accesses a send, authenticated with a send access token.
     * The returned [SendAccessResponse] contains encrypted fields that must be decrypted
     * client-side using the key derived from the URL fragment.
     * @param {string} access_token
     * @returns {Promise<SendAccessResponse>}
     */
    access_send(access_token) {
        const ptr0 = passStringToWasm0(access_token, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.sendclient_access_send(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Create a new [Send] and save it to the server.
     * @param {SendAddRequest} request
     * @returns {Promise<SendView>}
     */
    create(request) {
        const ret = wasm.sendclient_create(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Create a new file [Send] and save it to the server.
     *
     * `file_buffer` is the *plaintext* file content. It is encrypted internally under the send key
     * derived for this send, and its ciphertext length is sent to the server as `file_length` so
     * the server can enforce storage quotas before the upload (matching the legacy client's
     * encrypt-then-create ordering).
     *
     * Returns the created send, the encrypted file bytes, and the metadata needed to upload them.
     * After calling this, hand [`CreateFileSendResponse::encrypted_file_buffer`] and the upload
     * metadata to [`SendClient::upload_send_file`].
     * @param {SendAddRequest} request
     * @param {Uint8Array | number[]} file_buffer
     * @returns {Promise<CreateFileSendResponse>}
     */
    create_file_send(request, file_buffer) {
        const ptr0 = passArray8ToWasm0(file_buffer, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.sendclient_create_file_send(this.__wbg_ptr, addHeapObject(request), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Decrypt a [`SendAccessResponse`] into a [`SendAccessView`].
     *
     * `key_b64` is the URL-safe-base64 send key from the trailing segment of the send URL
     * fragment (16 bytes when decoded) — the same form [`SendAccessKey::from_url_b64`] accepts
     *
     * This is a temporary function to support the transition to fully using the SDK for Send logic
     * @param {string} key_b64
     * @param {SendAccessResponse} response
     * @returns {SendAccessView}
     */
    static decrypt_send_access(key_b64, response) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(key_b64, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.sendclient_decrypt_send_access(retptr, ptr0, len0, addHeapObject(response));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Decrypt a [`Send`] into a [`SendView`].
     * This is a temporary function to support the transition to fully using the SDK for Send logic
     * @param {Send} send
     * @returns {SendView}
     */
    decrypt_send(send) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.sendclient_decrypt_send(retptr, this.__wbg_ptr, addHeapObject(send));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Delete a [Send] from the server and remove it from local state.
     * @param {SendId} send_id
     * @returns {Promise<void>}
     */
    delete(send_id) {
        const ret = wasm.sendclient_delete(this.__wbg_ptr, addHeapObject(send_id));
        return takeObject(ret);
    }
    /**
     * Edit the [Send] and save it to the server.
     * @param {SendId} send_id
     * @param {SendEditRequest} request
     * @returns {Promise<SendView>}
     */
    edit(send_id, request) {
        const ret = wasm.sendclient_edit(this.__wbg_ptr, addHeapObject(send_id), addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Encrypt a send with the provided key. This should only be used when rotating encryption
     * keys in the Web client.
     *
     * Until Typescript based key-rotation is removed after completing the rollout of sdk-based
     * key-rotation, this method must be provided the new symmetric key in base64 format. See
     * PM-23084
     * @param {SendView} send_view
     * @param {B64} new_key
     * @returns {Promise<Send>}
     */
    encrypt_send_for_rotation(send_view, new_key) {
        const ret = wasm.sendclient_encrypt_send_for_rotation(this.__wbg_ptr, addHeapObject(send_view), addHeapObject(new_key));
        return takeObject(ret);
    }
    /**
     * Fetch a single [Send] by its ID from the server and persist it to local state.
     *
     * Unlike [`SendClient::get`], which only reads from local state, this makes a network request
     * and refreshes the locally stored copy. Returns the still-encrypted [Send] — matching what a
     * sync-notification diff needs to compare `revision_date` and update encrypted state without
     * a decrypt round-trip — rather than a [`SendView`](crate::SendView); callers that want the
     * decrypted form can pass the result to [`SendClient::decrypt`].
     * @param {SendId} send_id
     * @returns {Promise<Send>}
     */
    fetch(send_id) {
        const ret = wasm.sendclient_fetch(this.__wbg_ptr, addHeapObject(send_id));
        return takeObject(ret);
    }
    /**
     * Get a specific [Send] by its ID from state and decrypt it to a [SendView].
     * @param {SendId} send_id
     * @returns {Promise<SendView>}
     */
    get(send_id) {
        const ret = wasm.sendclient_get(this.__wbg_ptr, addHeapObject(send_id));
        return takeObject(ret);
    }
    /**
     * Gets file download data for a file send, authenticated with a send access token.
     * @param {string} access_token
     * @param {string} file_id
     * @returns {Promise<SendFileDownloadData>}
     */
    get_file_download_data(access_token, file_id) {
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passStringToWasm0(access_token, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passStringToWasm0(file_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.sendclient_get_file_download_data(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        return takeObject(ret);
    }
    /**
     * Get all sends from state and decrypt them to a list of [SendView].
     * @returns {Promise<SendView[]>}
     */
    list() {
        const ret = wasm.sendclient_list(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Remove the password from a [Send], saving the updated state to the server and local state.
     * @param {SendId} send_id
     * @returns {Promise<SendView>}
     */
    remove_password(send_id) {
        const ret = wasm.sendclient_remove_password(this.__wbg_ptr, addHeapObject(send_id));
        return takeObject(ret);
    }
    /**
     * Renew the upload URL for a file [Send].
     *
     * Returns a fresh upload URL if the previous one has expired.
     * @param {SendId} send_id
     * @param {string} file_id
     * @returns {Promise<string>}
     */
    renew_file_upload_url(send_id, file_id) {
        const ptr0 = passStringToWasm0(file_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.sendclient_renew_file_upload_url(this.__wbg_ptr, addHeapObject(send_id), ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Retry any [Send] deletions that previously failed (e.g. while offline), removing each from
     * the pending queue once the server confirms it is gone.
     * @returns {Promise<void>}
     */
    retry_pending_deletions() {
        const ret = wasm.sendclient_retry_pending_deletions(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Upload the encrypted file data for a file [Send].
     *
     * `data` must be the encrypted file content (encrypted with the send key).
     * `encrypted_file_name` is the encrypted file name string from [`CreateFileSendResponse`].
     *
     * `file_upload_type` and `upload_url` come from [`CreateFileSendResponse`] and select the
     * upload backend:
     * - [`FileUploadType::Direct`] uploads directly to the Bitwarden server via a multipart POST.
     *   The `upload_url` is ignored in this case (the direct endpoint is derived from the send and
     *   file IDs).
     * - [`FileUploadType::Azure`] `PUT`s the ciphertext to the pre-signed Azure Blob Storage
     *   `upload_url`. If that URL has expired, it is renewed once via
     *   [`SendClient::renew_file_upload_url`] and the upload is retried.
     * @param {SendId} send_id
     * @param {string} file_id
     * @param {string} encrypted_file_name
     * @param {FileUploadType} file_upload_type
     * @param {string} upload_url
     * @param {Uint8Array | number[]} data
     * @returns {Promise<void>}
     */
    upload_send_file(send_id, file_id, encrypted_file_name, file_upload_type, upload_url, data) {
        const val5 = +file_upload_type;
        let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3;
        try {
            ptr0 = passStringToWasm0(file_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passStringToWasm0(encrypted_file_name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
            ptr2 = passStringToWasm0(upload_url, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len2 = WASM_VECTOR_LEN;
            ptr3 = passArray8ToWasm0(data, wasm.__wbindgen_malloc);
            len3 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr3) { wasm.__wbindgen_free(ptr3, len3 * 1, 1); }
            if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 1, 1); }
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.sendclient_upload_send_file(this.__wbg_ptr, addHeapObject(send_id), ptr0, len0, ptr1, len1, val5, ptr2, len2, ptr3, len3);
        return takeObject(ret);
    }
}
if (Symbol.dispose) SendClient.prototype[Symbol.dispose] = SendClient.prototype.free;

/**
 * Indicates the version of Send data encryption that is being used
 * @enum {1}
 */
export const SendEncryptionType = Object.freeze({
    /**
     * V1 encryption (field by field)
     */
    V1: 1, "1": "V1",
});

/**
 * Client dedicated to receiving (anonymously accessing) a Send.
 *
 * Receiving is the only Send operation that may target a different Bitwarden instance than the
 * one the user is signed into: the target server is dictated by the Send link itself (e.g. a
 * self-hosted or other-region server). This client is therefore built from its own
 * [`ClientSettings`] and carries no user identity, tokens, or key store. Creating and editing
 * Sends never needs this, and should go through the regular
 * [`SendClient`](crate::SendClient).
 */
export class SendReceiveClient {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SendReceiveClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_sendreceiveclient_free(ptr, 0);
    }
    /**
     * Create a receive client targeting the instance described by `settings`.
     * @param {ClientSettings | null} [settings]
     */
    constructor(settings) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.sendreceiveclient___wasm_ts_new(retptr, isLikeNone(settings) ? 0 : addHeapObject(settings));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            SendReceiveClientFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Accesses a send, authenticated with a send access token.
     * The returned [SendAccessResponse] contains encrypted fields that must be decrypted
     * with [`Self::decrypt_send_access`] using the key from the URL fragment.
     * @param {string} access_token
     * @returns {Promise<SendAccessResponse>}
     */
    access_send(access_token) {
        const ptr0 = passStringToWasm0(access_token, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.sendreceiveclient_access_send(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Decrypt a [`SendAccessResponse`] into a [`SendAccessView`] using the URL-safe-base64 send
     * key from the trailing segment of the send URL fragment.
     * @param {string} key_b64
     * @param {SendAccessResponse} response
     * @returns {SendAccessView}
     */
    decrypt_send_access(key_b64, response) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passStringToWasm0(key_b64, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.sendreceiveclient_decrypt_send_access(retptr, this.__wbg_ptr, ptr0, len0, addHeapObject(response));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Decrypt a downloaded file-send blob using the URL-safe-base64 send key.
     * @param {string} key_b64
     * @param {Uint8Array | number[]} buffer
     * @returns {Uint8Array}
     */
    decrypt_send_access_file(key_b64, buffer) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(key_b64, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passArray8ToWasm0(buffer, wasm.__wbindgen_malloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.sendreceiveclient_decrypt_send_access_file(retptr, this.__wbg_ptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v3 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v3;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Gets file download data for a file send, authenticated with a send access token.
     * @param {string} access_token
     * @param {string} file_id
     * @returns {Promise<SendFileDownloadData>}
     */
    get_file_download_data(access_token, file_id) {
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passStringToWasm0(access_token, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passStringToWasm0(file_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        const ret = wasm.sendreceiveclient_get_file_download_data(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        return takeObject(ret);
    }
    /**
     * Hash `password` with the URL-safe-base64 send key into the `password_hash_b64` credential
     * expected by [`Self::request_send_access_token`].
     * @param {string} key_b64
     * @param {string} password
     * @returns {string}
     */
    hash_send_password(key_b64, password) {
        let deferred4_0;
        let deferred4_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            let ptr0, len0, ptr1, len1;
            try {
                ptr0 = passStringToWasm0(key_b64, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len0 = WASM_VECTOR_LEN;
                ptr1 = passStringToWasm0(password, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                len1 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                throw e;
            }
            wasm.sendreceiveclient_hash_send_password(retptr, this.__wbg_ptr, ptr0, len0, ptr1, len1);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr3 = r0;
            var len3 = r1;
            if (r3) {
                ptr3 = 0; len3 = 0;
                throw takeObject(r2);
            }
            deferred4_0 = ptr3;
            deferred4_1 = len3;
            return getStringFromWasm0(ptr3, len3);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
        }
    }
    /**
     * Requests a send access token from the identity server of the instance this client targets.
     *
     * For a password-protected Send, the request's credentials carry the hash returned by
     * [`Self::hash_send_password`]. Minting the token here, rather than through a signed-in
     * client, guarantees it (and any password hash) is only ever sent to the server that hosts
     * the Send.
     * @param {SendAccessTokenRequest} request
     * @returns {Promise<SendAccessTokenResponse>}
     */
    request_send_access_token(request) {
        const ret = wasm.sendreceiveclient_request_send_access_token(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
}
if (Symbol.dispose) SendReceiveClient.prototype[Symbol.dispose] = SendReceiveClient.prototype.free;

/**
 * Client for the Send sync handler, for callers that fetch sync data themselves (e.g. the Web
 * client) and only want the Send-persistence part of a sync run.
 */
export class SendSyncHandlerClient {
    static __wrap(ptr) {
        const obj = Object.create(SendSyncHandlerClient.prototype);
        obj.__wbg_ptr = ptr;
        SendSyncHandlerClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SendSyncHandlerClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_sendsynchandlerclient_free(ptr, 0);
    }
    /**
     * Persists the sends from a sync response. Call this after each sync.
     * @param {Send[]} sends
     * @returns {Promise<void>}
     */
    on_sync(sends) {
        const ptr0 = passArrayJsValueToWasm0(sends, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.sendsynchandlerclient_on_sync(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
}
if (Symbol.dispose) SendSyncHandlerClient.prototype[Symbol.dispose] = SendSyncHandlerClient.prototype.free;

/**
 * The type of Send, either text, file, or item
 * @enum {0 | 1 | 2}
 */
export const SendType = Object.freeze({
    /**
     * Text-based send
     */
    Text: 0, "0": "Text",
    /**
     * File-based send
     */
    File: 1, "1": "File",
    /**
     * Item-based send
     */
    Item: 2, "2": "Item",
});

/**
 * JavaScript wrapper for ServerCommunicationConfigClient
 *
 * This provides TypeScript access to the server communication configuration client,
 * allowing clients to check bootstrap requirements and retrieve cookies for HTTP requests.
 */
export class ServerCommunicationConfigClient {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ServerCommunicationConfigClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_servercommunicationconfigclient_free(ptr, 0);
    }
    /**
     * Creates a new ServerCommunicationConfigClient with a JavaScript repository and platform API
     *
     * The repository should be backed by StateProvider (or equivalent
     * storage mechanism) for persistence.
     *
     * # Arguments
     *
     * * `repository` - JavaScript implementation of the repository interface
     * * `platform_api` - JavaScript implementation of the platform API interface
     * @param {ServerCommunicationConfigRepository} repository
     * @param {ServerCommunicationConfigPlatformApi} platform_api
     */
    constructor(repository, platform_api) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.servercommunicationconfigclient___wasm_ts_new(retptr, addHeapObject(repository), addHeapObject(platform_api));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            ServerCommunicationConfigClientFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Acquires a cookie from the platform and saves it to the repository
     *
     * This method calls the platform API to trigger cookie acquisition (e.g., browser
     * redirect to IdP), then validates and stores the acquired cookie in the repository.
     *
     * # Arguments
     *
     * * `domain` - The server domain (e.g., "vault.acme.com")
     *
     * # Errors
     *
     * Returns an error if:
     * - Cookie acquisition was cancelled by the user
     * - Server configuration doesn't support SSO cookies (Direct bootstrap)
     * - Acquired cookie name doesn't match expected name
     * - Repository operations fail
     * @param {string} domain
     * @returns {Promise<AcquiredCookie[]>}
     */
    acquireCookie(domain) {
        const ptr0 = passStringToWasm0(domain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.servercommunicationconfigclient_acquireCookie(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Returns all cookies that should be included in requests to this server
     *
     * Returns an array of [cookie_name, cookie_value] pairs.
     *
     * # Arguments
     *
     * * `domain` - The server domain (e.g., "vault.acme.com")
     * @param {string} domain
     * @returns {Promise<any>}
     */
    cookies(domain) {
        const ptr0 = passStringToWasm0(domain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.servercommunicationconfigclient_cookies(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Retrieves the server communication configuration for a domain
     *
     * If no configuration exists, returns a default Direct bootstrap configuration.
     *
     * # Arguments
     *
     * * `domain` - The server domain (e.g., "vault.acme.com")
     *
     * # Errors
     *
     * Returns an error if the repository fails to retrieve the configuration.
     * @param {string} domain
     * @returns {Promise<ServerCommunicationConfig>}
     */
    getConfig(domain) {
        const ptr0 = passStringToWasm0(domain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.servercommunicationconfigclient_getConfig(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Returns all cookies that should be included in requests to this server
     * and triggers cookie acquisition if needed
     *
     * # Arguments
     *
     * * `domain` - The server domain (e.g., "vault.acme.com")
     * @param {string} domain
     * @returns {Promise<AcquiredCookie[]>}
     */
    getCookies(domain) {
        const ptr0 = passStringToWasm0(domain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.servercommunicationconfigclient_getCookies(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Determines if cookie bootstrapping is needed for this domain
     *
     * # Arguments
     *
     * * `domain` - The server domain (e.g., "vault.acme.com")
     * @param {string} domain
     * @returns {Promise<boolean>}
     */
    needsBootstrap(domain) {
        const ptr0 = passStringToWasm0(domain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.servercommunicationconfigclient_needsBootstrap(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Sets the server communication configuration using the domain from the config
     *
     * Extracts the `cookie_domain` from the `SsoCookieVendor` config and uses it as the
     * storage key. If the config is `Direct` or `cookie_domain` is not set, the call
     * is silently ignored.
     *
     * # Arguments
     *
     * * `config` - The server communication configuration to store
     *
     * # Errors
     *
     * Returns an error if the repository save operation fails
     * @param {SetCommunicationTypeRequest} request
     * @returns {Promise<void>}
     */
    setCommunicationTypeV2(request) {
        const ret = wasm.servercommunicationconfigclient_setCommunicationTypeV2(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Sets the server communication configuration for a domain
     *
     * This method saves the provided communication configuration to the repository.
     * Typically called when receiving the `/api/config` response from the server.
     * Previously acquired cookies are preserved automatically.
     *
     * # Arguments
     *
     * * `domain` - The server domain (e.g., "vault.acme.com")
     * * `request` - The server communication configuration to store
     *
     * # Errors
     *
     * Returns an error if the repository save operation fails
     * @param {string} domain
     * @param {SetCommunicationTypeRequest} request
     * @returns {Promise<void>}
     */
    setCommunicationType(domain, request) {
        const ptr0 = passStringToWasm0(domain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.servercommunicationconfigclient_setCommunicationType(this.__wbg_ptr, ptr0, len0, addHeapObject(request));
        return takeObject(ret);
    }
}
if (Symbol.dispose) ServerCommunicationConfigClient.prototype[Symbol.dispose] = ServerCommunicationConfigClient.prototype.free;

/**
 * Shared-unlock peer for WASM clients.
 */
export class SharedUnlockPeer {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SharedUnlockPeerFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_sharedunlockpeer_free(ptr, 0);
    }
    /**
     * Creates a new shared-unlock peer
     * @param {IpcClient} ipc_client
     * @param {SharedUnlockDriver} driver
     */
    constructor(ipc_client, driver) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            _assertClass(ipc_client, IpcClient);
            wasm.sharedunlockpeer___wasm_ts_new(retptr, ipc_client.__wbg_ptr, addHeapObject(driver));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0;
            SharedUnlockPeerFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Forwards a device event to the shared-unlock peer state machine.
     * @param {DeviceEvent} event
     * @returns {Promise<void>}
     */
    handle_device_event(event) {
        const ret = wasm.sharedunlockpeer_handle_device_event(this.__wbg_ptr, addHeapObject(event));
        return takeObject(ret);
    }
    /**
     * Sets which clients this peer shares one user's unlock state with. Defaults to none.
     * @param {UserId} user_id
     * @param {SharedUnlockClient[]} destinations
     */
    set_destinations(user_id, destinations) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const ptr0 = passArrayJsValueToWasm0(destinations, wasm.__wbindgen_malloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.sharedunlockpeer_set_destinations(retptr, this.__wbg_ptr, addHeapObject(user_id), ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Starts the shared-unlock peer
     * @param {AbortController | null} [abort_controller]
     * @returns {Promise<void>}
     */
    start(abort_controller) {
        const ret = wasm.sharedunlockpeer_start(this.__wbg_ptr, isLikeNone(abort_controller) ? 0 : addHeapObject(abort_controller));
        return takeObject(ret);
    }
}
if (Symbol.dispose) SharedUnlockPeer.prototype[Symbol.dispose] = SharedUnlockPeer.prototype.free;

/**
 * Client for interacting with the key-management state bridge. This is used to read and write
 * state held by the clients
 */
export class StateBridgeClient {
    static __wrap(ptr) {
        const obj = Object.create(StateBridgeClient.prototype);
        obj.__wbg_ptr = ptr;
        StateBridgeClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        StateBridgeClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_statebridgeclient_free(ptr, 0);
    }
    /**
     * Registers a the state bridge implementation provided by the host environment.
     * @param {WasmStateBridge} bridge_impl
     */
    register_bridge_impl(bridge_impl) {
        wasm.statebridgeclient_register_bridge_impl(this.__wbg_ptr, addHeapObject(bridge_impl));
    }
}
if (Symbol.dispose) StateBridgeClient.prototype[Symbol.dispose] = StateBridgeClient.prototype.free;

export class StateClient {
    static __wrap(ptr) {
        const obj = Object.create(StateClient.prototype);
        obj.__wbg_ptr = ptr;
        StateClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        StateClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_stateclient_free(ptr, 0);
    }
    /**
     * @param {Repositories} repositories
     */
    register_client_managed_repositories(repositories) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.stateclient_register_client_managed_repositories(retptr, this.__wbg_ptr, addHeapObject(repositories));
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) StateClient.prototype[Symbol.dispose] = StateClient.prototype.free;

export class TotpClient {
    static __wrap(ptr) {
        const obj = Object.create(TotpClient.prototype);
        obj.__wbg_ptr = ptr;
        TotpClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        TotpClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_totpclient_free(ptr, 0);
    }
    /**
     * Generates a TOTP code from a provided key
     *
     * # Arguments
     * - `key` - Can be:
     *     - A base32 encoded string
     *     - OTP Auth URI
     *     - Steam URI
     * - `time_ms` - Optional timestamp in milliseconds
     * @param {string} key
     * @param {number | null} [time_ms]
     * @returns {TotpResponse}
     */
    generate_totp(key, time_ms) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val2 = +(isLikeNone(time_ms) ? 0 : time_ms);
            const ptr0 = passStringToWasm0(key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.totpclient_generate_totp(retptr, this.__wbg_ptr, ptr0, len0, !isLikeNone(time_ms), val2);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return takeObject(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) TotpClient.prototype[Symbol.dispose] = TotpClient.prototype.free;

/**
 * Client for unlocking and locking the vault in memory, and for minting session keys and
 * unlocking the vault with one.
 */
export class UnlockClient {
    static __wrap(ptr) {
        const obj = Object.create(UnlockClient.prototype);
        obj.__wbg_ptr = ptr;
        UnlockClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        UnlockClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_unlockclient_free(ptr, 0);
    }
    /**
     * Clear the in-memory user and organization keys, retaining the client instance so that a
     * later [`UnlockClient::unlock`] re-unlocks it.
     *
     * On WASM, unlocking also copies the user key into client-held state through the
     * key-management state bridge, so locking clears it there as well. The in-memory keys are
     * cleared first, so the SDK is locked even if the state bridge call fails.
     * @returns {Promise<void>}
     */
    lock() {
        const ret = wasm.unlockclient_lock(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Unlock the client with the supplied unlock factor.
     *
     * [`UnlockMethod::Legacy`] initializes the user's crypto state from the request, as
     * `CryptoClient::initialize_user_crypto` does, and returns its errors as
     * [`UnlockError::EncryptionSettings`].
     *
     * If the client is already unlocked, this returns [`UnlockError::AlreadyUnlocked`] before
     * doing any work and leaves the client's keys untouched. The check only looks at whether a
     * user key is present: it does not check which key the client holds, or whether it belongs
     * to the user or account in the request.
     * @param {UnlockMethod} method
     * @returns {Promise<void>}
     */
    unlock(method) {
        const ret = wasm.unlockclient_unlock(this.__wbg_ptr, addHeapObject(method));
        return takeObject(ret);
    }
}
if (Symbol.dispose) UnlockClient.prototype[Symbol.dispose] = UnlockClient.prototype.free;

/**
 * Content namespace of an [UnsignedSharedKey].
 * @enum {1 | 2 | 3 | 4 | 5 | 6 | 7}
 */
export const UnsignedSharedKeyNamespace = Object.freeze({
    /**
     * An organization key shared with an organization member.
     */
    OrganizationKey: 1, "1": "OrganizationKey",
    /**
     * A user key shared with an emergency access grantee.
     */
    EmergencyAccess: 2, "2": "EmergencyAccess",
    /**
     * A user key shared with an organization for account recovery.
     */
    AccountRecovery: 3, "3": "AccountRecovery",
    /**
     * A user key shared with a passkey PRF key pair.
     */
    PasskeyPrf: 4, "4": "PasskeyPrf",
    /**
     * A user key shared with a trusted device key pair.
     */
    TrustedDeviceEncryption: 5, "5": "TrustedDeviceEncryption",
    /**
     * A provider key shared with a provider member.
     */
    ProviderKey: 6, "6": "ProviderKey",
    /**
     * A user key shared with a device that requested login.
     */
    AuthRequest: 7, "7": "AuthRequest",
});

/**
 * @enum {0 | 1 | 2 | 3 | 4 | 5}
 */
export const UriMatchType = Object.freeze({
    Domain: 0, "0": "Domain",
    Host: 1, "1": "Host",
    StartsWith: 2, "2": "StartsWith",
    Exact: 3, "3": "Exact",
    RegularExpression: 4, "4": "RegularExpression",
    Never: 5, "5": "Never",
});

/**
 * Client for managing the cryptographic machinery of a user account, including key-rotation.
 */
export class UserCryptoManagementClient {
    static __wrap(ptr) {
        const obj = Object.create(UserCryptoManagementClient.prototype);
        obj.__wbg_ptr = ptr;
        UserCryptoManagementClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        UserCryptoManagementClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_usercryptomanagementclient_free(ptr, 0);
    }
    /**
     * Changes the account's KDF settings, and sets them on the server.
     * @param {string} password
     * @param {Kdf} new_kdf
     * @returns {Promise<void>}
     */
    change_kdf(password, new_kdf) {
        const ptr0 = passStringToWasm0(password, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.usercryptomanagementclient_change_kdf(this.__wbg_ptr, ptr0, len0, addHeapObject(new_kdf));
        return takeObject(ret);
    }
    /**
     * Fetches the emergency access public keys for V1 emergency access memberships for the user.
     * These have to be trusted manually be the user before rotating.
     * @returns {Promise<V1EmergencyAccessMembership[]>}
     */
    get_untrusted_emergency_access_public_keys() {
        const ret = wasm.usercryptomanagementclient_get_untrusted_emergency_access_public_keys(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * The organization and emergency access public keys the user has to confirm as trusted before
     * a key rotation.
     *
     * When the rotation creates a V2 upgrade token, the organization list is empty. Organization
     * admins update account recovery from that token, so the user confirms nothing. Every other
     * rotation returns one entry per organization the user is enrolled in for account recovery.
     *
     * Emergency access grantees always need a confirmation, because every rotation shares the new
     * user key with each of them.
     * @param {UpgradeTokenAction} upgrade_token_action
     * @returns {Promise<UntrustedMembershipsResponse>}
     */
    get_untrusted_memberships(upgrade_token_action) {
        const ret = wasm.usercryptomanagementclient_get_untrusted_memberships(this.__wbg_ptr, addHeapObject(upgrade_token_action));
        return takeObject(ret);
    }
    /**
     * The organization public keys the user has to confirm as trusted before a key rotation.
     *
     * When the rotation creates a V2 upgrade token, the list is empty. Organization admins update
     * account recovery from that token, so the user confirms nothing. Every other rotation returns
     * one entry per organization the user is enrolled in for account recovery.
     * @param {UpgradeTokenAction} upgrade_token_action
     * @returns {Promise<V1OrganizationMembership[]>}
     */
    get_untrusted_organization_public_keys(upgrade_token_action) {
        const ret = wasm.usercryptomanagementclient_get_untrusted_organization_public_keys(this.__wbg_ptr, addHeapObject(upgrade_token_action));
        return takeObject(ret);
    }
    /**
     * Migrates an initialized account to Key Connector unlock.
     *
     * Requires the client to be unlocked so the current user key is available in memory.
     * @param {string} key_connector_url
     * @returns {Promise<void>}
     */
    migrate_to_key_connector(key_connector_url) {
        const ptr0 = passStringToWasm0(key_connector_url, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.usercryptomanagementclient_migrate_to_key_connector(this.__wbg_ptr, ptr0, len0);
        return takeObject(ret);
    }
    /**
     * Combines a password change and user key rotation into a single request.
     *
     * Before rotating, this checks whether the user's public key encryption key pair needs
     * regeneration and fixes it if necessary. This ensures that key rotation can proceed even
     * if the existing private key is corrupt.
     *
     * A V1 user key stays V1 unless `force-upgrade-v2-encryption` is on.
     * @param {PasswordChangeAndRotateUserKeysRequest} request
     * @returns {Promise<void>}
     */
    password_change_and_rotate_user_keys(request) {
        const ret = wasm.usercryptomanagementclient_password_change_and_rotate_user_keys(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Returns the PIN settings sub-client.
     * @returns {PinSettingsClient}
     */
    pin_settings() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.usercryptomanagementclient_pin_settings(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return PinSettingsClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Checks whether the user's public key encryption key pair needs regeneration, and if so,
     * generates a new key pair and submits it to the server.
     *
     * If regeneration is performed, the updated [`WrappedAccountCryptographicState`] is
     * persisted via the state bridge (when registered).
     *
     * Requires the client to be unlocked so the current user key is available in memory.
     * Only applicable to V1 encryption accounts.
     * @returns {Promise<boolean>}
     */
    regenerate_public_key_encryption_key_pair_if_needed() {
        const ret = wasm.usercryptomanagementclient_regenerate_public_key_encryption_key_pair_if_needed(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Returns whether the client may prompt the user to migrate to v2 encryption.
     *
     * [`MigrationPermission::Wait`] means the user is still inside the two-week grace period and
     * the prompt must not be shown. [`MigrationPermission::Migrate`] means the grace period has
     * elapsed.
     *
     * The first call has a side effect: when no timestamp is stored, it writes
     * the current timestamp and returns [`MigrationPermission::Wait`]. The
     * window is therefore two weeks from the first call, not from login. A
     * client that never calls this method never opens the window.
     *
     * The SDK never clears the timestamp. Clearing is the client's decision
     * and resets the window. The timestamp is persisted so a user who logs out
     * often cannot avoid the prompt indefinitely.
     *
     * Panics when no state bridge is registered.
     * @returns {Promise<MigrationPermission>}
     */
    request_permission_to_migrate_to_v2() {
        const ret = wasm.usercryptomanagementclient_request_permission_to_migrate_to_v2(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Rotates the user's encryption keys without a password change.
     *
     * The server takes only a V2 account here. A V1 user is refused with
     * `RotateUserKeysError::UpgradeRequired` unless `force-upgrade-v2-encryption` is on.
     * @param {RotateUserKeysRequest} request
     * @returns {Promise<void>}
     */
    rotate_user_keys(request) {
        const ret = wasm.usercryptomanagementclient_rotate_user_keys(this.__wbg_ptr, addHeapObject(request));
        return takeObject(ret);
    }
    /**
     * Checks whether the user's public key encryption key pair needs regeneration.
     *
     * Returns `true` if the key pair is missing, corrupt, or doesn't match the public key on
     * the server. Returns `false` if the key pair is valid or if regeneration is not applicable
     * (e.g., user key not available, V2 encryption account).
     * @returns {Promise<boolean>}
     */
    should_regenerate_public_key_encryption_key_pair() {
        const ret = wasm.usercryptomanagementclient_should_regenerate_public_key_encryption_key_pair(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Records the id of the user's current user key with the server, and stores it as the id the
     * server knows.
     *
     * Safe to call when no backfill is needed, but [`Self::user_key_id_needs_backfill`] avoids the
     * round trip.
     *
     * Requires the client to be unlocked so the current user key is available in memory.
     * @returns {Promise<void>}
     */
    user_key_id_backfill() {
        const ret = wasm.usercryptomanagementclient_user_key_id_backfill(this.__wbg_ptr);
        return takeObject(ret);
    }
    /**
     * Returns whether the server is missing the id of the user's current user key.
     * @returns {Promise<boolean>}
     */
    user_key_id_needs_backfill() {
        const ret = wasm.usercryptomanagementclient_user_key_id_needs_backfill(this.__wbg_ptr);
        return takeObject(ret);
    }
}
if (Symbol.dispose) UserCryptoManagementClient.prototype[Symbol.dispose] = UserCryptoManagementClient.prototype.free;

export class VaultClient {
    static __wrap(ptr) {
        const obj = Object.create(VaultClient.prototype);
        obj.__wbg_ptr = ptr;
        VaultClientFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        VaultClientFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_vaultclient_free(ptr, 0);
    }
    /**
     * Attachment related operations.
     * @returns {AttachmentsClient}
     */
    attachments() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.vaultclient_attachments(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return AttachmentsClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Cipher risk evaluation operations.
     * @returns {CipherRiskClient}
     */
    cipher_risk() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.vaultclient_cipher_risk(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return CipherRiskClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Cipher related operations.
     * @returns {CiphersClient}
     */
    ciphers() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.vaultclient_ciphers(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return CiphersClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Collection related operations.
     *
     * This nested accessor is kept for backwards compatibility. New callers should prefer the
     * `collections()` accessor registered directly on the top-level Password Manager client.
     * @returns {CollectionsClient}
     */
    collections() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.vaultclient_collections(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return CollectionsClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Folder related operations.
     * @returns {FoldersClient}
     */
    folders() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.vaultclient_folders(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return FoldersClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * TOTP related operations.
     * @returns {TotpClient}
     */
    totp() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.vaultclient_totp(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return TotpClient.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) VaultClient.prototype[Symbol.dispose] = VaultClient.prototype.free;

/**
 * A request read by a connector page, held while the page produces the response.
 */
export class WebConnectorResponder {
    static __wrap(ptr) {
        const obj = Object.create(WebConnectorResponder.prototype);
        obj.__wbg_ptr = ptr;
        WebConnectorResponderFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        WebConnectorResponderFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_webconnectorresponder_free(ptr, 0);
    }
    /**
     * Encrypts the response and returns the callback URL to navigate to. The responder can't be
     * used afterwards.
     * @param {Uint8Array | number[]} response
     * @returns {string}
     */
    encrypt_response(response) {
        let deferred3_0;
        let deferred3_1;
        try {
            let ptr, retptr, ptr0, len0;
            try {
                ptr = this.__destroy_into_raw();
                retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
                ptr0 = passArray8ToWasm0(response, wasm.__wbindgen_malloc);
                len0 = WASM_VECTOR_LEN;
            } catch (e) {
                if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
                if (ptr) wasm.__wbg_webconnectorresponder_free(ptr, 1);
                throw e;
            }
            wasm.webconnectorresponder_encrypt_response(retptr, ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            var ptr2 = r0;
            var len2 = r1;
            if (r3) {
                ptr2 = 0; len2 = 0;
                throw takeObject(r2);
            }
            deferred3_0 = ptr2;
            deferred3_1 = len2;
            return getStringFromWasm0(ptr2, len2);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
        }
    }
    /**
     * Reads a request from the connector page's URL fragment, with or without the leading `#`.
     * @param {Connector} connector
     * @param {string} fragment
     * @returns {WebConnectorResponder}
     */
    static read_request(connector, fragment) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            const val2 = +connector;
            const ptr0 = passStringToWasm0(fragment, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            wasm.webconnectorresponder_read_request(retptr, val2, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return WebConnectorResponder.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * The initiator's request parameters.
     * @returns {Uint8Array}
     */
    request() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
            wasm.webconnectorresponder_request(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
            if (r3) {
                throw takeObject(r2);
            }
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_free(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) WebConnectorResponder.prototype[Symbol.dispose] = WebConnectorResponder.prototype.free;

/**
 * Sends an `AutotypeGetCredentialsRequest` to the desktop render process, asking for the
 * credentials to autotype into the focused app. The response's `credentials` is empty when no
 * vault item matches.
 *
 * The response doesn't identify the app it's for. Keep the focused app's identity from before
 * sending the request, and confirm that app is still focused before typing. If it isn't, the user
 * has switched apps, and nothing should be typed.
 *
 * The render process must have called `registerAutotypeRenderHandlers` first. Otherwise the
 * request fails (for example, with a "no handler found" error) or waits until `abort_signal`
 * fires.
 *
 * There is no built-in timeout, so always pass `abort_signal` (for example
 * `AbortSignal.timeout(ms)`). Without one, the request never completes if the render process
 * doesn't respond.
 * @param {IpcClient} ipc_client
 * @param {AutotypeRunningApp} app
 * @param {AbortSignal | null} [abort_signal]
 * @returns {Promise<AutotypeGetCredentialsResponse>}
 */
export function autotypeRequestGetCredentials(ipc_client, app, abort_signal) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.autotypeRequestGetCredentials(ipc_client.__wbg_ptr, addHeapObject(app), isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
    return takeObject(ret);
}

/**
 * Asks the desktop main process which applications are currently running.
 *
 * An empty list could mean there are no apps running, or that the apps running
 * didn't have the matching data needed for use with Autotype.
 *
 * There is no built-in timeout: the request waits until main responds or `abort_signal` aborts,
 * so pass a signal (for example `AbortSignal.timeout(ms)`) when the wait needs a bound.
 * @param {IpcClient} ipc_client
 * @param {AbortSignal | null} [abort_signal]
 * @returns {Promise<AutotypeListRunningAppsResponse>}
 */
export function autotypeRequestListRunningApps(ipc_client, abort_signal) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.autotypeRequestListRunningApps(ipc_client.__wbg_ptr, isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
    return takeObject(ret);
}

/**
 * Sends an `AutotypeSetEnabledRequest` to the desktop main process and reports whether the
 * requested change was successful.
 *
 * There is no built-in timeout: the request waits until main responds or `abort_signal` aborts,
 * so pass a signal (for example `AbortSignal.timeout(ms)`) when the wait needs a bound.
 * @param {IpcClient} ipc_client
 * @param {boolean} enabled
 * @param {AbortSignal | null} [abort_signal]
 * @returns {Promise<AutotypeSetEnabledResponse>}
 */
export function autotypeRequestSetEnabled(ipc_client, enabled, abort_signal) {
    _assertClass(ipc_client, IpcClient);
    const val1 = +enabled;
    const ret = wasm.autotypeRequestSetEnabled(ipc_client.__wbg_ptr, val1, isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
    return takeObject(ret);
}

/**
 * Sends an `AutotypeSetKeyboardShortcutRequest` to the desktop main process and reports whether
 * the requested shortcut was applied.
 *
 * There is no built-in timeout: the request waits until main responds or `abort_signal` aborts,
 * so pass a signal (for example `AbortSignal.timeout(ms)`) when the wait needs a bound.
 * @param {IpcClient} ipc_client
 * @param {string[]} shortcut
 * @param {AbortSignal | null} [abort_signal]
 * @returns {Promise<AutotypeSetKeyboardShortcutResponse>}
 */
export function autotypeRequestSetKeyboardShortcut(ipc_client, shortcut, abort_signal) {
    _assertClass(ipc_client, IpcClient);
    const ptr0 = passArrayJsValueToWasm0(shortcut, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.autotypeRequestSetKeyboardShortcut(ipc_client.__wbg_ptr, ptr0, len0, isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
    return takeObject(ret);
}

/**
 * Make this context the Flight Recorder collector for its client, storing events from its
 * forwarders and answering their read requests.
 * @param {IpcClient} ipc_client
 * @param {FlightRecorderCollectorRole} role
 * @returns {Promise<void>}
 */
export function enableFlightRecorderCollection(ipc_client, role) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.enableFlightRecorderCollection(ipc_client.__wbg_ptr, addHeapObject(role));
    return takeObject(ret);
}

/**
 * Make this context a Flight Recorder forwarder: send captured events, including those captured
 * so far, to the collector at `destination`. Events from the IPC stack itself stay local. Only
 * the first call has effect.
 * @param {IpcClient} ipc_client
 * @param {Endpoint} destination
 */
export function enableFlightRecorderForwarding(ipc_client, destination) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        _assertClass(ipc_client, IpcClient);
        wasm.enableFlightRecorderForwarding(retptr, ipc_client.__wbg_ptr, addHeapObject(destination));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

/**
 * Generate a new SSH key pair
 *
 * # Arguments
 * - `key_algorithm` - The algorithm to use for the key pair
 *
 * # Returns
 * - `Ok(SshKey)` if the key was successfully generated
 * - `Err(KeyGenerationError)` if the key could not be generated
 * @param {KeyAlgorithm} key_algorithm
 * @returns {SshKeyView}
 */
export function generate_ssh_key(key_algorithm) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.generate_ssh_key(retptr, addHeapObject(key_algorithm));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
        if (r2) {
            throw takeObject(r1);
        }
        return takeObject(r0);
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

/**
 * Convert a PCKS8 or OpenSSH encrypted or unencrypted private key
 * to an OpenSSH private key with public key and fingerprint
 *
 * # Arguments
 * - `imported_key` - The private key to convert
 * - `password` - The password to use for decrypting the key
 *
 * # Returns
 * - `Ok(SshKey)` if the key was successfully coneverted
 * - `Err(PasswordRequired)` if the key is encrypted and no password was provided
 * - `Err(WrongPassword)` if the password provided is incorrect
 * - `Err(Parsing)` if the key could not be parsed
 * - `Err(UnsupportedKeyType)` if the key type is not supported
 * @param {string} imported_key
 * @param {string | null} [password]
 * @returns {SshKeyView}
 */
export function import_ssh_key(imported_key, password) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passStringToWasm0(imported_key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = isLikeNone(password) ? 0 : passStringToWasm0(password, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
            throw e;
        }
        wasm.import_ssh_key(retptr, ptr0, len0, ptr1, len1);
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
        if (r2) {
            throw takeObject(r1);
        }
        return takeObject(r0);
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

/**
 * Initialize the SDK. Must be called before using any other API.
 * Only the first invocation has effect; subsequent calls are ignored.
 *
 * - `log_level`: Minimum level for console output. Defaults to `Info`.
 * - `flight_recorder_level`: Minimum level for the flight recorder. Defaults to `Info`.
 * - `flight_recorder_buffer_size`: Ring-buffer capacity for the flight recorder. Defaults to 1000.
 *   Pass `0` to disable the flight recorder entirely.
 * @param {LogLevel | null} [log_level]
 * @param {LogLevel | null} [flight_recorder_level]
 * @param {number | null} [flight_recorder_buffer_size]
 */
export function init_sdk(log_level, flight_recorder_level, flight_recorder_buffer_size) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.init_sdk(retptr, isLikeNone(log_level) ? 5 : log_level, isLikeNone(flight_recorder_level) ? 5 : flight_recorder_level, isLikeNone(flight_recorder_buffer_size) ? Number.MAX_SAFE_INTEGER : (flight_recorder_buffer_size) >>> 0);
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

/**
 * Registers shared-unlock biometrics RPC handlers on the IPC client.
 * @param {IpcClient} ipc_client
 * @param {BiometricsUnlock} biometrics_unlock
 * @returns {Promise<void>}
 */
export function ipcRegisterBiometricsHandlers(ipc_client, biometrics_unlock) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.ipcRegisterBiometricsHandlers(ipc_client.__wbg_ptr, addHeapObject(biometrics_unlock));
    return takeObject(ret);
}

/**
 * Registers a DiscoverHandler so that the client can respond to DiscoverRequests.
 * @param {IpcClient} ipc_client
 * @param {DiscoverResponse} response
 * @returns {Promise<void>}
 */
export function ipcRegisterDiscoverHandler(ipc_client, response) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.ipcRegisterDiscoverHandler(ipc_client.__wbg_ptr, addHeapObject(response));
    return takeObject(ret);
}

/**
 * Sends an `AuthenticateBiometrics` RPC request to the desktop renderer.
 * @param {IpcClient} ipc_client
 * @param {AbortSignal | null} [abort_signal]
 * @returns {Promise<boolean>}
 */
export function ipcRequestAuthenticateBiometrics(ipc_client, abort_signal) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.ipcRequestAuthenticateBiometrics(ipc_client.__wbg_ptr, isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
    return takeObject(ret);
}

/**
 * Sends a DiscoverRequest to the specified destination and returns the response.
 * @param {IpcClient} ipc_client
 * @param {Endpoint} destination
 * @param {AbortSignal | null} [abort_signal]
 * @returns {Promise<DiscoverResponse>}
 */
export function ipcRequestDiscover(ipc_client, destination, abort_signal) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.ipcRequestDiscover(ipc_client.__wbg_ptr, addHeapObject(destination), isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
    return takeObject(ret);
}

/**
 * Sends a `GetBiometricsStatus` RPC request to the desktop renderer
 * @param {IpcClient} ipc_client
 * @param {UserId} user_id
 * @param {AbortSignal | null} [abort_signal]
 * @returns {Promise<BiometricsStatus>}
 */
export function ipcRequestGetBiometricsStatus(ipc_client, user_id, abort_signal) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.ipcRequestGetBiometricsStatus(ipc_client.__wbg_ptr, addHeapObject(user_id), isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
    return takeObject(ret);
}

/**
 * Sends an `UnlockBiometrics` RPC request to the desktop renderer.
 * @param {IpcClient} ipc_client
 * @param {UserId} user_id
 * @param {AbortSignal | null} [abort_signal]
 * @returns {Promise<UnlockBiometricsResponse>}
 */
export function ipcRequestUnlockBiometrics(ipc_client, user_id, abort_signal) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.ipcRequestUnlockBiometrics(ipc_client.__wbg_ptr, addHeapObject(user_id), isLikeNone(abort_signal) ? 0 : addHeapObject(abort_signal));
    return takeObject(ret);
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isAcceptInviteLinkError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isAcceptInviteLinkError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isAccessSendError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isAccessSendError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isAccountCryptographyInitializationError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isAccountCryptographyInitializationError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isAccountRecoveryMasterPasswordError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isAccountRecoveryMasterPasswordError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isAccountRecoveryMemberError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isAccountRecoveryMemberError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isAccountRecoveryV2UpgradeError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isAccountRecoveryV2UpgradeError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isAcquireCookieError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isAcquireCookieError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isAlreadyRunningError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isAlreadyRunningError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isApiKeyLoginError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isApiKeyLoginError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isBroadcastError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isBroadcastError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isBulkUpdateCollectionsCipherError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isBulkUpdateCollectionsCipherError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCallError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCallError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isChangeKdfError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isChangeKdfError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isChangeLoginPasswordError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isChangeLoginPasswordError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isChannelError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isChannelError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCipherAdminGetAttachmentDownloadUrlError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCipherAdminGetAttachmentDownloadUrlError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCipherCreateAttachmentError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCipherCreateAttachmentError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCipherDeleteAttachmentError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCipherDeleteAttachmentError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCipherError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCipherError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCipherGetAttachmentDownloadUrlError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCipherGetAttachmentDownloadUrlError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCipherRenewFileUploadUrlError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCipherRenewFileUploadUrlError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCipherRiskError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCipherRiskError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCipherUpgradeAttachmentError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCipherUpgradeAttachmentError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCollectionDecryptError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCollectionDecryptError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCollectionEncryptError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCollectionEncryptError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCreateAttachmentAdminError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCreateAttachmentAdminError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCreateCipherAdminError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCreateCipherAdminError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCreateCipherError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCreateCipherError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCreateFileSendError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCreateFileSendError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCreateFolderError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCreateFolderError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCreateSendError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCreateSendError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCryptoClientError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCryptoClientError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCryptoError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCryptoError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isCryptoSyncError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isCryptoSyncError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDatabaseError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDatabaseError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDecryptEmergencyAccessAttachmentError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDecryptEmergencyAccessAttachmentError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDecryptError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDecryptError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDecryptFileError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDecryptFileError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDecryptListError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDecryptListError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDeleteAttachmentAdminError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDeleteAttachmentAdminError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDeleteCipherAdminError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDeleteCipherAdminError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDeleteCipherError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDeleteCipherError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDeleteSendError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDeleteSendError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDeriveKeyConnectorError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDeriveKeyConnectorError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isDeserializeError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isDeserializeError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEditCipherAdminError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEditCipherAdminError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEditCipherError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEditCipherError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEditFolderError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEditFolderError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEditSendError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEditSendError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessAcceptError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessAcceptError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessApproveError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessApproveError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessConfirmError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessConfirmError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessDeleteError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessDeleteError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessGetError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessGetError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessGetGrantorPoliciesError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessGetGrantorPoliciesError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessInitiateError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessInitiateError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessInviteError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessInviteError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessListGrantedError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessListGrantedError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessListTrustedError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessListTrustedError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessReinviteError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessReinviteError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessRejectError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessRejectError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessTakeoverError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessTakeoverError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessUpdateError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessUpdateError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEmergencyAccessViewError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEmergencyAccessViewError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEncryptError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEncryptError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEncryptFileError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEncryptFileError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEncryptionSettingsError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEncryptionSettingsError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isEnrollAdminPasswordResetError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isEnrollAdminPasswordResetError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isExportError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isExportError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isFetchSendError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isFetchSendError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isGenBytesError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isGenBytesError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isGenRangeError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isGenRangeError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isGetAssignedOrgCiphersAdminError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isGetAssignedOrgCiphersAdminError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isGetCipherError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isGetCipherError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isGetFileDownloadDataError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isGetFileDownloadDataError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isGetFolderError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isGetFolderError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isGetOrganizationCiphersAdminError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isGetOrganizationCiphersAdminError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isGetSendError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isGetSendError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isImportError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isImportError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isInviteLinkError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isInviteLinkError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isKeyGenerationError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isKeyGenerationError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isKeyIdBackfillError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isKeyIdBackfillError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isKeyPairRegenerationError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isKeyPairRegenerationError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isMakeKeysError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isMakeKeysError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isMakeOrganizationKeysError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isMakeOrganizationKeysError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isManagedSettingsError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isManagedSettingsError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isMasterPasswordError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isMasterPasswordError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isMigrateToKeyConnectorError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isMigrateToKeyConnectorError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isMoveCipherError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isMoveCipherError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isOrganizationDomainsError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isOrganizationDomainsError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isOrganizationKeyIdBackfillError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isOrganizationKeyIdBackfillError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isOrganizationUsersManagementError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isOrganizationUsersManagementError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isPasswordError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isPasswordError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isPasswordLoginError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isPasswordLoginError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isPasswordPreloginError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isPasswordPreloginError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isPasswordRulesError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isPasswordRulesError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isPeerStartError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isPeerStartError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isPinSettingsError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isPinSettingsError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isReceiveError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isReceiveError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isRegistrationError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isRegistrationError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isReinitUserCryptoError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isReinitUserCryptoError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isRemoveSendPasswordError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isRemoveSendPasswordError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isRenewFileUploadUrlError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isRenewFileUploadUrlError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isRequestError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isRequestError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isRestoreCipherAdminError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isRestoreCipherAdminError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isRestoreCipherError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isRestoreCipherError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isRotateCryptographyStateError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isRotateCryptographyStateError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isRotateUserKeysError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isRotateUserKeysError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isSendAccessDecryptError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isSendAccessDecryptError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isSendAccessKeyError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isSendAccessKeyError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isSendDecryptError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isSendDecryptError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isSendEncryptError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isSendEncryptError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isSendSyncError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isSendSyncError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isServerCommunicationConfigRepositoryError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isServerCommunicationConfigRepositoryError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isSshKeyExportError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isSshKeyExportError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isSshKeyImportError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isSshKeyImportError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isStateRegistryError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isStateRegistryError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isSubscribeError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isSubscribeError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isSyncError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isSyncError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isTestError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isTestError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isTotpError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isTotpError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isTypedReceiveError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isTypedReceiveError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isUnlockError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isUnlockError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isUploadSendFileError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isUploadSendFileError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isUsernameError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isUsernameError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * @param {any} error
 * @returns {boolean}
 */
export function isWebConnectorError(error) {
    const borrow0 = addBorrowedObject(error);
    try {
        const ret = wasm.isWebConnectorError(borrow0);
        return ret !== 0;
    } finally {
        heap[stack_pointer++] = undefined;
    }
}

/**
 * This registers the Autotype handlers so the client responds to Autotype requests through
 * the `RawJsAutotypeDriver`. Call this on the desktop main process's IPC client.
 * @param {IpcClient} ipc_client
 * @param {AutotypeDriver} driver
 * @returns {Promise<void>}
 */
export function registerAutotypeHandlers(ipc_client, driver) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.registerAutotypeHandlers(ipc_client.__wbg_ptr, addHeapObject(driver));
    return takeObject(ret);
}

/**
 * This registers the Autotype handlers so the client responds to Autotype requests from the
 * main process through the `RawJsAutotypeRenderDriver`. Call this on the desktop render
 * process's IPC client.
 * @param {IpcClient} ipc_client
 * @param {AutotypeRenderDriver} driver
 * @returns {Promise<void>}
 */
export function registerAutotypeRenderHandlers(ipc_client, driver) {
    _assertClass(ipc_client, IpcClient);
    const ret = wasm.registerAutotypeRenderHandlers(ipc_client.__wbg_ptr, addHeapObject(driver));
    return takeObject(ret);
}

/**
 * Puts the default migrations of the encrypted migrator back for the clients that are set up after
 * this call.
 */
export function reset_test_encrypted_migrator_scheduler() {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.reset_test_encrypted_migrator_scheduler(retptr);
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

/**
 * Makes the encrypted migrator run `trigger_delay_ms` after the last unlock or sync of a user. It
 * runs only `migration`, or every migration when `migration` is `undefined`.
 *
 * Call `reset_test_encrypted_migrator_scheduler` after the test.
 * @param {TestMigration | null | undefined} migration
 * @param {number} trigger_delay_ms
 */
export function set_test_encrypted_migrator_scheduler(migration, trigger_delay_ms) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        const val1 = +trigger_delay_ms;
        wasm.set_test_encrypted_migrator_scheduler(retptr, isLikeNone(migration) ? 0 : addHeapObject(migration), val1);
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}
export function __wbg_Error_208446807d0d1e30(arg0, arg1) {
    const ret = Error(getStringFromWasm0(arg0, arg1));
    return addHeapObject(ret);
}
export function __wbg_Number_ff192a72a0dcdf6d(arg0) {
    const ret = Number(getObject(arg0));
    return ret;
}
export function __wbg_String_8564e559799eccda(arg0, arg1) {
    const ret = String(getObject(arg1));
    const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
}
export function __wbg___wbindgen_bigint_get_as_i64_11da4b52cd0aedef(arg0, arg1) {
    const v = getObject(arg1);
    const ret = typeof(v) === 'bigint' ? v : undefined;
    getDataViewMemory0().setBigInt64((arg0 >>> 0) + 8 * 1, isLikeNone(ret) ? BigInt(0) : ret, true);
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, !isLikeNone(ret), true);
}
export function __wbg___wbindgen_boolean_get_4f1baf9a00be3c74(arg0) {
    const v = getObject(arg0);
    const ret = typeof(v) === 'boolean' ? v : undefined;
    return isLikeNone(ret) ? 0xFFFFFF : ret ? 1 : 0;
}
export function __wbg___wbindgen_debug_string_f249a2a76caa9a55(arg0, arg1) {
    const ret = debugString(getObject(arg1));
    const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
}
export function __wbg___wbindgen_in_3f58a9d3b3a7eed2(arg0, arg1) {
    const ret = getObject(arg0) in getObject(arg1);
    return ret;
}
export function __wbg___wbindgen_is_bigint_5fa10641e039d3ef(arg0) {
    const ret = typeof(getObject(arg0)) === 'bigint';
    return ret;
}
export function __wbg___wbindgen_is_function_741ff2bb612836f5(arg0) {
    const ret = typeof(getObject(arg0)) === 'function';
    return ret;
}
export function __wbg___wbindgen_is_null_c22311b1cc228e3a(arg0) {
    const ret = getObject(arg0) === null;
    return ret;
}
export function __wbg___wbindgen_is_object_8b968c3ab8e96595(arg0) {
    const val = getObject(arg0);
    const ret = typeof(val) === 'object' && val !== null;
    return ret;
}
export function __wbg___wbindgen_is_string_fc456fee5d3317de(arg0) {
    const ret = typeof(getObject(arg0)) === 'string';
    return ret;
}
export function __wbg___wbindgen_is_undefined_be5b34249ff1fc15(arg0) {
    const ret = getObject(arg0) === undefined;
    return ret;
}
export function __wbg___wbindgen_jsval_eq_38d7bfbe4cc84039(arg0, arg1) {
    const ret = getObject(arg0) === getObject(arg1);
    return ret;
}
export function __wbg___wbindgen_jsval_loose_eq_b2f214e2e4b30e36(arg0, arg1) {
    const ret = getObject(arg0) == getObject(arg1);
    return ret;
}
export function __wbg___wbindgen_number_get_934b640d0889af78(arg0, arg1) {
    const obj = getObject(arg1);
    const ret = typeof(obj) === 'number' ? obj : undefined;
    getDataViewMemory0().setFloat64((arg0 >>> 0) + 8 * 1, isLikeNone(ret) ? 0 : ret, true);
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, !isLikeNone(ret), true);
}
export function __wbg___wbindgen_string_from_utf8_lossy_396336d3428c3bd9(arg0, arg1) {
    const ret = decodeText(getArrayU8FromWasm0(arg0, arg1));
    return addHeapObject(ret);
}
export function __wbg___wbindgen_string_get_7ce8eee7fd327545(arg0, arg1) {
    const obj = getObject(arg1);
    const ret = typeof(obj) === 'string' ? obj : undefined;
    var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    var len1 = WASM_VECTOR_LEN;
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
}
export function __wbg___wbindgen_throw_4c88d8bf264fd984(arg0, arg1) {
    throw new Error(getStringFromWasm0(arg0, arg1));
}
export function __wbg__wbg_cb_unref_09736879a3f67559(arg0) {
    getObject(arg0)._wbg_cb_unref();
}
export function __wbg_abort_75a93bc755ef5425() { return handleError(function (arg0) {
    getObject(arg0).abort();
}, arguments); }
export function __wbg_abort_d3b62653236ec492(arg0, arg1) {
    getObject(arg0).abort(getObject(arg1));
}
export function __wbg_abort_f8d1589eb0c65ee2(arg0) {
    getObject(arg0).abort();
}
export function __wbg_acquireCookies_b7cc8b47fb53ce62() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).acquireCookies(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_addEventListener_8e6a022f9229e5e0(arg0, arg1, arg2, arg3) {
    getObject(arg0).addEventListener(getStringFromWasm0(arg1, arg2), getObject(arg3));
}
export function __wbg_append_2636721c685d9a4d() { return handleError(function (arg0, arg1, arg2, arg3, arg4) {
    getObject(arg0).append(getStringFromWasm0(arg1, arg2), getStringFromWasm0(arg3, arg4));
}, arguments); }
export function __wbg_append_7cc5bae365027e0d() { return handleError(function (arg0, arg1, arg2, arg3) {
    getObject(arg0).append(getStringFromWasm0(arg1, arg2), getObject(arg3));
}, arguments); }
export function __wbg_append_ba9a4dc30a0323fd() { return handleError(function (arg0, arg1, arg2, arg3, arg4) {
    getObject(arg0).append(getStringFromWasm0(arg1, arg2), getStringFromWasm0(arg3, arg4));
}, arguments); }
export function __wbg_append_e9090dde2c1b8cae() { return handleError(function (arg0, arg1, arg2, arg3, arg4, arg5) {
    getObject(arg0).append(getStringFromWasm0(arg1, arg2), getObject(arg3), getStringFromWasm0(arg4, arg5));
}, arguments); }
export function __wbg_arrayBuffer_2c99a9ba14ba536c() { return handleError(function (arg0) {
    const ret = getObject(arg0).arrayBuffer();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_authenticate_biometrics_41f85f82ce9e7e1c() { return handleError(function (arg0) {
    const ret = getObject(arg0).authenticate_biometrics();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_beginSsoEnrollment_77e949cf2320474c() { return handleError(function (arg0) {
    const ret = getObject(arg0).beginSsoEnrollment();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_body_0da01a9a056907d8(arg0) {
    const ret = getObject(arg0).body;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_buffer_aca05a93c046db1a(arg0) {
    const ret = getObject(arg0).buffer;
    return addHeapObject(ret);
}
export function __wbg_byobRequest_18280c78e462544c(arg0) {
    const ret = getObject(arg0).byobRequest;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_byteLength_c5f3c188d5252e5b(arg0) {
    const ret = getObject(arg0).byteLength;
    return ret;
}
export function __wbg_byteOffset_63cdc7b38f33a45e(arg0) {
    const ret = getObject(arg0).byteOffset;
    return ret;
}
export function __wbg_call_40b008ba32f73991() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).call(getObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_call_a410eb4b59ed5965() { return handleError(function (arg0, arg1, arg2) {
    const ret = getObject(arg0).call(getObject(arg1), getObject(arg2));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_cancel_b195250778e9d8e7(arg0) {
    const ret = getObject(arg0).cancel();
    return addHeapObject(ret);
}
export function __wbg_cancelled_1dd4fc14bed83364() { return handleError(function (arg0) {
    const ret = getObject(arg0).cancelled();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_catch_fd4c7ea14fde9d83(arg0, arg1) {
    const ret = getObject(arg0).catch(getObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_cipher_f16537039c634b8b(arg0) {
    const ret = getObject(arg0).cipher;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_clearTimeout_122249a6036df0eb(arg0) {
    const ret = clearTimeout(takeObject(arg0));
    return addHeapObject(ret);
}
export function __wbg_clearTimeout_1daad5c6ee4fcd3b(arg0) {
    const ret = clearTimeout(takeObject(arg0));
    return addHeapObject(ret);
}
export function __wbg_clear_507b74bbfa06114d() { return handleError(function (arg0) {
    const ret = getObject(arg0).clear();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_clear_account_cryptographic_state_4689c5f90d35d26c(arg0) {
    const ret = getObject(arg0).clear_account_cryptographic_state();
    return addHeapObject(ret);
}
export function __wbg_clear_encrypted_pin_1b7ca97269a5188a(arg0) {
    const ret = getObject(arg0).clear_encrypted_pin();
    return addHeapObject(ret);
}
export function __wbg_clear_ephemeral_pin_envelope_b52263ae70ae2a8a(arg0) {
    const ret = getObject(arg0).clear_ephemeral_pin_envelope();
    return addHeapObject(ret);
}
export function __wbg_clear_kdf_config_b3ff015a0c044f1b(arg0) {
    const ret = getObject(arg0).clear_kdf_config();
    return addHeapObject(ret);
}
export function __wbg_clear_masterpassword_unlock_data_62423f6474fb4d07(arg0) {
    const ret = getObject(arg0).clear_masterpassword_unlock_data();
    return addHeapObject(ret);
}
export function __wbg_clear_persistent_pin_envelope_acc5b376cea96059(arg0) {
    const ret = getObject(arg0).clear_persistent_pin_envelope();
    return addHeapObject(ret);
}
export function __wbg_clear_pin_length_cca205b696c99565(arg0) {
    const ret = getObject(arg0).clear_pin_length();
    return addHeapObject(ret);
}
export function __wbg_clear_user_key_76f0dea57b1c0be3(arg0) {
    const ret = getObject(arg0).clear_user_key();
    return addHeapObject(ret);
}
export function __wbg_clear_user_key_id_29751eb91de1f275(arg0) {
    const ret = getObject(arg0).clear_user_key_id();
    return addHeapObject(ret);
}
export function __wbg_clear_v2_encrypted_migrations_grace_period_start_ebe86e98c490534f(arg0) {
    const ret = getObject(arg0).clear_v2_encrypted_migrations_grace_period_start();
    return addHeapObject(ret);
}
export function __wbg_clear_v2_upgrade_token_fc697426b55e0d86(arg0) {
    const ret = getObject(arg0).clear_v2_upgrade_token();
    return addHeapObject(ret);
}
export function __wbg_clear_webauthn_prf_unlock_data_7c50f830db50c81a(arg0) {
    const ret = getObject(arg0).clear_webauthn_prf_unlock_data();
    return addHeapObject(ret);
}
export function __wbg_close_294d3f727cb7a844() { return handleError(function (arg0) {
    getObject(arg0).close();
}, arguments); }
export function __wbg_close_70d38255291ae4c8(arg0) {
    getObject(arg0).close();
}
export function __wbg_close_bf94aa7e38b9a94b() { return handleError(function (arg0) {
    getObject(arg0).close();
}, arguments); }
export function __wbg_collectionviewnodeitem_new(arg0) {
    const ret = CollectionViewNodeItem.__wrap(arg0);
    return addHeapObject(ret);
}
export function __wbg_create_8853e9d4d0f625e5(arg0) {
    const ret = Object.create(getObject(arg0));
    return addHeapObject(ret);
}
export function __wbg_debug_29e5044b8c3730bb(arg0) {
    console.debug(getObject(arg0));
}
export function __wbg_debug_ea189879294316f2(arg0, arg1, arg2, arg3) {
    console.debug(getObject(arg0), getObject(arg1), getObject(arg2), getObject(arg3));
}
export function __wbg_delete_a1677b105dc0626e() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).delete(getObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_done_57e08d0be6e30c02(arg0) {
    const ret = getObject(arg0).done;
    return ret;
}
export function __wbg_endEnrollment_1301856e137d3f88() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).endEnrollment(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_enqueue_c11626eae1c54509() { return handleError(function (arg0, arg1) {
    getObject(arg0).enqueue(getObject(arg1));
}, arguments); }
export function __wbg_entries_7bb1459bd9b5c2b9(arg0) {
    const ret = Object.entries(getObject(arg0));
    return addHeapObject(ret);
}
export function __wbg_entries_fb0b3ba27a6e0bf7(arg0) {
    const ret = getObject(arg0).entries();
    return addHeapObject(ret);
}
export function __wbg_error_029b9735617abe23() { return handleError(function (arg0) {
    const ret = getObject(arg0).error;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}, arguments); }
export function __wbg_error_4167aec8b2f9a946(arg0, arg1, arg2, arg3) {
    console.error(getObject(arg0), getObject(arg1), getObject(arg2), getObject(arg3));
}
export function __wbg_error_757e9472f8410341(arg0, arg1) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg0;
        deferred0_1 = arg1;
        console.error(getStringFromWasm0(arg0, arg1));
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}
export function __wbg_error_d1fc0193610e0e39(arg0) {
    console.error(getObject(arg0));
}
export function __wbg_fetch_41d29a2b2428e0c7(arg0, arg1) {
    const ret = getObject(arg0).fetch(getObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_fetch_7a37768ab67c5bd8(arg0) {
    const ret = fetch(getObject(arg0));
    return addHeapObject(ret);
}
export function __wbg_folder_0d0c6eb6a9fb729b(arg0) {
    const ret = getObject(arg0).folder;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_from_eac91875c8a5ffa4(arg0) {
    const ret = Array.from(getObject(arg0));
    return addHeapObject(ret);
}
export function __wbg_getAll_fd2f81391609135a() { return handleError(function (arg0) {
    const ret = getObject(arg0).getAll();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_getFullYear_94114da14f235fca(arg0) {
    const ret = getObject(arg0).getFullYear();
    return ret;
}
export function __wbg_getRandomValues_01076ebaa66264dc() { return handleError(function (arg0, arg1) {
    globalThis.crypto.getRandomValues(getArrayU8FromWasm0(arg0, arg1));
}, arguments); }
export function __wbg_getRandomValues_2dd18d196cda08aa() { return handleError(function (arg0, arg1) {
    globalThis.crypto.getRandomValues(getArrayU8FromWasm0(arg0, arg1));
}, arguments); }
export function __wbg_getReader_6912875434814e8c() { return handleError(function (arg0) {
    const ret = getObject(arg0).getReader();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_getTime_edc91481cbc4cd78(arg0) {
    const ret = getObject(arg0).getTime();
    return ret;
}
export function __wbg_get_04460113a102037e() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).get(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_get_083140c9a81ea496() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).get(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_get_11cdb8f6851d3b73() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).get(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_get_2080c49015e35254() { return handleError(function (arg0, arg1) {
    const ret = Reflect.get(getObject(arg0), getObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_get_28e93b39c2f1f735() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).get(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_get_3e7d0feae205d645() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).get(getObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_get_53fa2575c26693de() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).get(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_get_635eea311fa1a291() { return handleError(function (arg0, arg1) {
    const ret = Reflect.get(getObject(arg0), getObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_get_8296b8a128d4dcf7() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).get(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_get_access_token_8baa6d130938ba3c(arg0) {
    const ret = getObject(arg0).get_access_token();
    return addHeapObject(ret);
}
export function __wbg_get_account_cryptographic_state_cc7e4381834f7be7(arg0) {
    const ret = getObject(arg0).get_account_cryptographic_state();
    return addHeapObject(ret);
}
export function __wbg_get_autotype_credentials_55fd05b616805d3c() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).get_autotype_credentials(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_get_biometrics_status_447df46591f5e194() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).get_biometrics_status(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_get_client_name_375e3cd6f023cb08() { return handleError(function (arg0) {
    const ret = getObject(arg0).get_client_name();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_get_d33f765babda95c2() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).get(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_get_d7176cfb76d71114(arg0, arg1) {
    const ret = getObject(arg0)[arg1 >>> 0];
    return addHeapObject(ret);
}
export function __wbg_get_done_3bf2b4a34e149301(arg0) {
    const ret = getObject(arg0).done;
    return isLikeNone(ret) ? 0xFFFFFF : ret ? 1 : 0;
}
export function __wbg_get_ebd12fca7aee92b7() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).get(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_get_encrypted_pin_8ec69b438a9e0b87(arg0) {
    const ret = getObject(arg0).get_encrypted_pin();
    return addHeapObject(ret);
}
export function __wbg_get_ephemeral_pin_envelope_987478b16bc0c748(arg0) {
    const ret = getObject(arg0).get_ephemeral_pin_envelope();
    return addHeapObject(ret);
}
export function __wbg_get_kdf_config_7a444398ee6d8984(arg0) {
    const ret = getObject(arg0).get_kdf_config();
    return addHeapObject(ret);
}
export function __wbg_get_last_activity_30b7b34096d419a2() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).get_last_activity(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_get_last_manual_lock_79046a7022c99e40() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).get_last_manual_lock(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_get_masterpassword_unlock_data_0c12b434b01ed39f(arg0) {
    const ret = getObject(arg0).get_masterpassword_unlock_data();
    return addHeapObject(ret);
}
export function __wbg_get_persistent_pin_envelope_648ba8e5a3e1fab3(arg0) {
    const ret = getObject(arg0).get_persistent_pin_envelope();
    return addHeapObject(ret);
}
export function __wbg_get_pin_length_48633bdf0106f571(arg0) {
    const ret = getObject(arg0).get_pin_length();
    return addHeapObject(ret);
}
export function __wbg_get_unchecked_e6325ad374eff861(arg0, arg1) {
    const ret = getObject(arg0)[arg1 >>> 0];
    return addHeapObject(ret);
}
export function __wbg_get_user_key_84504635a6e34380(arg0) {
    const ret = getObject(arg0).get_user_key();
    return addHeapObject(ret);
}
export function __wbg_get_user_key_id_e27402a35e48f3b7(arg0) {
    const ret = getObject(arg0).get_user_key_id();
    return addHeapObject(ret);
}
export function __wbg_get_v2_encrypted_migrations_grace_period_start_0917b6b8324a5de2(arg0) {
    const ret = getObject(arg0).get_v2_encrypted_migrations_grace_period_start();
    return addHeapObject(ret);
}
export function __wbg_get_v2_upgrade_token_2f261c220718f8e5(arg0) {
    const ret = getObject(arg0).get_v2_upgrade_token();
    return addHeapObject(ret);
}
export function __wbg_get_value_9454480da7066d61(arg0) {
    const ret = getObject(arg0).value;
    return addHeapObject(ret);
}
export function __wbg_get_vault_url_6ce28c90a4d1712f() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).get_vault_url(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_get_webauthn_prf_unlock_data_2f6ddd4c8a4c3d27(arg0) {
    const ret = getObject(arg0).get_webauthn_prf_unlock_data();
    return addHeapObject(ret);
}
export function __wbg_get_with_ref_key_fc601247060b7204(arg0, arg1) {
    const ret = getObject(arg0)[getObject(arg1)];
    return addHeapObject(ret);
}
export function __wbg_has_2c4d5cf25ec8c1cf() { return handleError(function (arg0, arg1) {
    const ret = Reflect.has(getObject(arg0), getObject(arg1));
    return ret;
}, arguments); }
export function __wbg_headers_5fc0106c076eb731(arg0) {
    const ret = getObject(arg0).headers;
    return addHeapObject(ret);
}
export function __wbg_incomingmessage_new(arg0) {
    const ret = IncomingMessage.__wrap(arg0);
    return addHeapObject(ret);
}
export function __wbg_info_de6804ab5ccca7f9(arg0, arg1, arg2, arg3) {
    console.info(getObject(arg0), getObject(arg1), getObject(arg2), getObject(arg3));
}
export function __wbg_info_ef9e889444913d2f(arg0) {
    console.info(getObject(arg0));
}
export function __wbg_instanceof_ArrayBuffer_12cdaa4161423e6b(arg0) {
    let result;
    try {
        result = getObject(arg0) instanceof ArrayBuffer;
    } catch (_) {
        result = false;
    }
    const ret = result;
    return ret;
}
export function __wbg_instanceof_DomException_b0152473e22fa2bf(arg0) {
    let result;
    try {
        result = getObject(arg0) instanceof DOMException;
    } catch (_) {
        result = false;
    }
    const ret = result;
    return ret;
}
export function __wbg_instanceof_IdbRequest_b569d50ff3c32e39(arg0) {
    let result;
    try {
        result = getObject(arg0) instanceof IDBRequest;
    } catch (_) {
        result = false;
    }
    const ret = result;
    return ret;
}
export function __wbg_instanceof_Map_0b4fc8b62e73f163(arg0) {
    let result;
    try {
        result = getObject(arg0) instanceof Map;
    } catch (_) {
        result = false;
    }
    const ret = result;
    return ret;
}
export function __wbg_instanceof_Response_5b0b4f7f1daeae51(arg0) {
    let result;
    try {
        result = getObject(arg0) instanceof Response;
    } catch (_) {
        result = false;
    }
    const ret = result;
    return ret;
}
export function __wbg_instanceof_Uint8Array_d7aeb0dcb3108fea(arg0) {
    let result;
    try {
        result = getObject(arg0) instanceof Uint8Array;
    } catch (_) {
        result = false;
    }
    const ret = result;
    return ret;
}
export function __wbg_ipcclientsubscription_new(arg0) {
    const ret = IpcClientSubscription.__wrap(arg0);
    return addHeapObject(ret);
}
export function __wbg_isArray_bcf1376d0d732d08(arg0) {
    const ret = Array.isArray(getObject(arg0));
    return ret;
}
export function __wbg_isSafeInteger_1a35ba4d31e71d38(arg0) {
    const ret = Number.isSafeInteger(getObject(arg0));
    return ret;
}
export function __wbg_iterator_e4c5e8f68ada7b58() {
    const ret = Symbol.iterator;
    return addHeapObject(ret);
}
export function __wbg_length_186163212ffe79c3(arg0) {
    const ret = getObject(arg0).length;
    return ret;
}
export function __wbg_length_b03a0fabb109b1e9(arg0) {
    const ret = getObject(arg0).length;
    return ret;
}
export function __wbg_list_2d538ccba6d2d905() { return handleError(function (arg0) {
    const ret = getObject(arg0).list();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_list_611ddc44623f0c92() { return handleError(function (arg0) {
    const ret = getObject(arg0).list();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_list_689afd4c1414951d() { return handleError(function (arg0) {
    const ret = getObject(arg0).list();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_list_ac02d83f613e0e8f() { return handleError(function (arg0) {
    const ret = getObject(arg0).list();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_list_bcfbd9f0a4af536d() { return handleError(function (arg0) {
    const ret = getObject(arg0).list();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_list_e836c5c9147fbcd6() { return handleError(function (arg0) {
    const ret = getObject(arg0).list();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_list_f519ed499ad30a6e() { return handleError(function (arg0) {
    const ret = getObject(arg0).list();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_list_running_apps_5bab0bf4540b9b1d() { return handleError(function (arg0) {
    const ret = getObject(arg0).list_running_apps();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_list_users_c1822ad7920b0a7f() { return handleError(function (arg0) {
    const ret = getObject(arg0).list_users();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_local_user_data_key_state_6d3f1558c78736f1(arg0) {
    const ret = getObject(arg0).local_user_data_key_state;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_lock_user_858351f4380823cb() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).lock_user(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_mark_02911540bf9df543() { return handleError(function (arg0, arg1, arg2, arg3) {
    getObject(arg0).mark(getStringFromWasm0(arg1, arg2), getObject(arg3));
}, arguments); }
export function __wbg_mark_d7532e17b96dd2af() { return handleError(function (arg0, arg1, arg2) {
    getObject(arg0).mark(getStringFromWasm0(arg1, arg2));
}, arguments); }
export function __wbg_measure_2b6bca8631e565fe() { return handleError(function (arg0, arg1, arg2) {
    const ret = performance.measure(getStringFromWasm0(arg0, arg1), getObject(arg2));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_measure_4c2bc20aead7ebc3() { return handleError(function (arg0, arg1, arg2, arg3, arg4, arg5, arg6) {
    getObject(arg0).measure(getStringFromWasm0(arg1, arg2), getStringFromWasm0(arg3, arg4), getStringFromWasm0(arg5, arg6));
}, arguments); }
export function __wbg_measure_e7ea5589cf275af4() { return handleError(function (arg0, arg1, arg2, arg3) {
    getObject(arg0).measure(getStringFromWasm0(arg1, arg2), getObject(arg3));
}, arguments); }
export function __wbg_measure_f71ad0c1b0d28159() { return handleError(function (arg0, arg1, arg2) {
    const ret = performance.measure(getStringFromWasm0(arg0, arg1), getObject(arg2));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_name_7d5a865f2ff82e44(arg0, arg1) {
    const ret = getObject(arg1).name;
    const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
}
export function __wbg_needs_migration_01581c989a0f08e7() { return handleError(function (arg0) {
    const ret = getObject(arg0).needs_migration();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_new_0_36d738a0c8cfac43() {
    const ret = new Date();
    return addHeapObject(ret);
}
export function __wbg_new_11c60128a232c146(arg0, arg1) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg0;
        deferred0_1 = arg1;
        const ret = new Error(getStringFromWasm0(arg0, arg1));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}
export function __wbg_new_13de428334042d26(arg0) {
    const ret = new Uint8Array(getObject(arg0));
    return addHeapObject(ret);
}
export function __wbg_new_277c27c26f94cbc2() { return handleError(function () {
    const ret = new Headers();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_new_37eb45aaf5eeb820() {
    const ret = new Array();
    return addHeapObject(ret);
}
export function __wbg_new_5f28518387ad0e34() { return handleError(function () {
    const ret = new AbortController();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_new_7075786089b89c5e() {
    const ret = new Map();
    return addHeapObject(ret);
}
export function __wbg_new_787b9fb330d55d78(arg0, arg1) {
    const ret = new Error(getStringFromWasm0(arg0, arg1));
    return addHeapObject(ret);
}
export function __wbg_new_bb74001155cb8ca8() {
    const ret = new Error();
    return addHeapObject(ret);
}
export function __wbg_new_cd4348290afae586() {
    const ret = new Object();
    return addHeapObject(ret);
}
export function __wbg_new_f4899d76fa1e1831() { return handleError(function () {
    const ret = new FormData();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_new_from_slice_b8daf545a41c6aa0(arg0, arg1) {
    const ret = new Uint8Array(getArrayU8FromWasm0(arg0, arg1));
    return addHeapObject(ret);
}
export function __wbg_new_typed_e09da9dae6ee5935(arg0, arg1) {
    try {
        var state0 = {a: arg0, b: arg1};
        var cb0 = (arg0, arg1) => {
            const a = state0.a;
            state0.a = 0;
            try {
                return wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___js_sys_25c056533a369a60___Function_fn_wasm_bindgen_ba64a1eca2f8cf26___JsValue_____wasm_bindgen_ba64a1eca2f8cf26___sys__Undefined___js_sys_25c056533a369a60___Function_fn_wasm_bindgen_ba64a1eca2f8cf26___JsValue_____wasm_bindgen_ba64a1eca2f8cf26___sys__Undefined_______true_(a, state0.b, arg0, arg1);
            } finally {
                state0.a = a;
            }
        };
        const ret = new Promise(cb0);
        return addHeapObject(ret);
    } finally {
        state0.a = 0;
    }
}
export function __wbg_new_with_byte_offset_and_length_3cd32055a417f095(arg0, arg1, arg2) {
    const ret = new Uint8Array(getObject(arg0), arg1 >>> 0, arg2 >>> 0);
    return addHeapObject(ret);
}
export function __wbg_new_with_length_01b143a7e5dd5a3e(arg0) {
    const ret = new Uint8Array(arg0 >>> 0);
    return addHeapObject(ret);
}
export function __wbg_new_with_length_a3dc62dea6e2e158(arg0) {
    const ret = new Array(arg0 >>> 0);
    return addHeapObject(ret);
}
export function __wbg_new_with_str_and_init_d9f6b5611184e16b() { return handleError(function (arg0, arg1, arg2) {
    const ret = new Request(getStringFromWasm0(arg0, arg1), getObject(arg2));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_new_with_u8_array_sequence_and_options_ca80bf9b8bbc67cf() { return handleError(function (arg0, arg1) {
    const ret = new Blob(getObject(arg0), getObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_next_178c1651c11432b3(arg0) {
    const ret = getObject(arg0).next;
    return addHeapObject(ret);
}
export function __wbg_next_af5ac6a08bb0a717() { return handleError(function (arg0) {
    const ret = getObject(arg0).next();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_now_043d245551b22f9c(arg0) {
    const ret = getObject(arg0).now();
    return ret;
}
export function __wbg_now_463ac581d2fc7ea3() {
    const ret = Date.now();
    return ret;
}
export function __wbg_now_6529a5b9809f34e4() { return handleError(function () {
    const ret = performance.now();
    return ret;
}, arguments); }
export function __wbg_now_bf853f4e1c219473() { return handleError(function () {
    const ret = performance.now();
    return ret;
}, arguments); }
export function __wbg_now_e7c6795a7f81e10f(arg0) {
    const ret = getObject(arg0).now();
    return ret;
}
export function __wbg_objectStore_a2b5ae038954c7ba() { return handleError(function (arg0, arg1, arg2) {
    const ret = getObject(arg0).objectStore(getStringFromWasm0(arg1, arg2));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_of_e7ea0fcd535c1444(arg0, arg1) {
    const ret = Array.of(getObject(arg0), getObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_on_peer_state_530b56e71346b3ba() { return handleError(function (arg0, arg1, arg2) {
    const ret = getObject(arg0).on_peer_state(takeObject(arg1), takeObject(arg2));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_onepasswordaccount_new(arg0) {
    const ret = OnePasswordAccount.__wrap(arg0);
    return addHeapObject(ret);
}
export function __wbg_organization_890da8603340d380(arg0) {
    const ret = getObject(arg0).organization;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_organization_shared_key_5cfbf295dbc86030(arg0) {
    const ret = getObject(arg0).organization_shared_key;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_outgoingmessage_new(arg0) {
    const ret = OutgoingMessage.__wrap(arg0);
    return addHeapObject(ret);
}
export function __wbg_outgoingmessage_unwrap(arg0) {
    const ret = OutgoingMessage.__unwrap(getObject(arg0));
    return ret;
}
export function __wbg_parse_c3f72b5a24f83c01() { return handleError(function (arg0, arg1) {
    const ret = JSON.parse(getStringFromWasm0(arg0, arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_performSsoLogin_8ab6f473b151cc58() { return handleError(function (arg0, arg1, arg2, arg3, arg4) {
    const ret = getObject(arg0).performSsoLogin(getStringFromWasm0(arg1, arg2), getStringFromWasm0(arg3, arg4));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_performance_7e4e4494fdc9d07a(arg0) {
    const ret = getObject(arg0).performance;
    return addHeapObject(ret);
}
export function __wbg_performance_90c06c93c8d655e5() {
    const ret = globalThis.performance;
    return addHeapObject(ret);
}
export function __wbg_policy_41798759348c826e(arg0) {
    const ret = getObject(arg0).policy;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_preventDefault_cfb06b02e7406899(arg0) {
    getObject(arg0).preventDefault();
}
export function __wbg_prototypesetcall_13162965d1fe7aa3(arg0, arg1, arg2) {
    Uint8Array.prototype.set.call(getArrayU8FromWasm0(arg0, arg1), getObject(arg2));
}
export function __wbg_provideTotp_f6c26bacc70db2c1() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).provideTotp(arg1 >>> 0);
    return addHeapObject(ret);
}, arguments); }
export function __wbg_provideVerificationCode_a6553e03846bbff9() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).provideVerificationCode(arg1 >>> 0);
    return addHeapObject(ret);
}, arguments); }
export function __wbg_push_c9f4893fc209f768(arg0, arg1) {
    const ret = getObject(arg0).push(getObject(arg1));
    return ret;
}
export function __wbg_put_45e63ad2e48de8d7() { return handleError(function (arg0, arg1, arg2) {
    const ret = getObject(arg0).put(getObject(arg1), getObject(arg2));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_queueMicrotask_1e8503a8a690f0a3(arg0) {
    const ret = getObject(arg0).queueMicrotask;
    return addHeapObject(ret);
}
export function __wbg_queueMicrotask_4a1a4d8dd332373b(arg0) {
    queueMicrotask(getObject(arg0));
}
export function __wbg_read_e3bea75dace70752(arg0) {
    const ret = getObject(arg0).read();
    return addHeapObject(ret);
}
export function __wbg_releaseLock_eddf1401c763f0b9(arg0) {
    getObject(arg0).releaseLock();
}
export function __wbg_removeAll_05a83b3d3d367fec() { return handleError(function (arg0) {
    const ret = getObject(arg0).removeAll();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeAll_4202f1005dc86765() { return handleError(function (arg0) {
    const ret = getObject(arg0).removeAll();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeAll_67c00edba92de062() { return handleError(function (arg0) {
    const ret = getObject(arg0).removeAll();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeAll_73dfbcfcee4621b5() { return handleError(function (arg0) {
    const ret = getObject(arg0).removeAll();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeAll_c203c37189606463() { return handleError(function (arg0) {
    const ret = getObject(arg0).removeAll();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeAll_ca7d5d27a90a93c1() { return handleError(function (arg0) {
    const ret = getObject(arg0).removeAll();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeAll_fe2c94e625ce0d65() { return handleError(function (arg0) {
    const ret = getObject(arg0).removeAll();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeBulk_332f0439adf9e0e1() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).removeBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeBulk_47632aee816495d1() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).removeBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeBulk_50e0f3528aaaa64d() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).removeBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeBulk_a3c90c07879d2039() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).removeBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeBulk_a75db3e47db6de98() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).removeBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeBulk_d4dcdc69131085df() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).removeBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_removeBulk_fed6f2b807621171() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).removeBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_remove_0da67d0cec590cda() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).remove(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_remove_5246ae3401601929() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).remove(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_remove_5478dc84a4ec4515() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).remove(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_remove_8f06976b16823115() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).remove(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_remove_978c440b0d3517c0() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).remove(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_remove_9e9aadd3b34c30e3() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).remove(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_remove_e645215b73a6bbc2() { return handleError(function (arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).remove(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_resolve_b44aa34e24ec1216() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).resolve(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_resolve_dbf78ab4942478b0(arg0) {
    const ret = Promise.resolve(getObject(arg0));
    return addHeapObject(ret);
}
export function __wbg_respond_d97c023ee981d1f5() { return handleError(function (arg0, arg1) {
    getObject(arg0).respond(arg1 >>> 0);
}, arguments); }
export function __wbg_result_11a492b710594c52() { return handleError(function (arg0) {
    const ret = getObject(arg0).result;
    return addHeapObject(ret);
}, arguments); }
export function __wbg_run_c8142b7fb706bc82() { return handleError(function (arg0) {
    const ret = getObject(arg0).run();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_save_551fcb5cc63f648d() { return handleError(function (arg0, arg1, arg2, arg3) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).save(getStringFromWasm0(arg1, arg2), takeObject(arg3));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_send_409388b6f6d0a569(arg0) {
    const ret = getObject(arg0).send;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_send_a5683c6da1857ca0() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).send(getObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_setBulk_05c7e207765456af() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).setBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_setBulk_1185b6e443cf36cd() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).setBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_setBulk_5c4116de6338ecb2() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).setBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_setBulk_64118766d73a1e5f() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).setBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_setBulk_ddd71ecde8bb2647() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).setBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_setBulk_f188ce057f6c5063() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).setBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_setBulk_f954a2566ec8f764() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).setBulk(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_setTimeout_98d9e1ec0fa68b48() { return handleError(function (arg0, arg1) {
    const ret = setTimeout(getObject(arg0), arg1);
    return addHeapObject(ret);
}, arguments); }
export function __wbg_setTimeout_b4a9096784635514(arg0, arg1) {
    const ret = setTimeout(getObject(arg0), arg1);
    return addHeapObject(ret);
}
export function __wbg_set_00c08bddda55b970() { return handleError(function (arg0, arg1, arg2, arg3) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set(getStringFromWasm0(arg1, arg2), takeObject(arg3));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_set_225205880d554721() { return handleError(function (arg0, arg1, arg2, arg3) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set(getStringFromWasm0(arg1, arg2), takeObject(arg3));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_set_2793479888329cb6() { return handleError(function (arg0, arg1, arg2) {
    const ret = Reflect.set(getObject(arg0), getObject(arg1), getObject(arg2));
    return ret;
}, arguments); }
export function __wbg_set_323c531a8d9d021e() { return handleError(function (arg0, arg1, arg2, arg3) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set(getStringFromWasm0(arg1, arg2), takeObject(arg3));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_set_4fd06b7cac0b5c13() { return handleError(function (arg0, arg1, arg2, arg3) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set(getStringFromWasm0(arg1, arg2), takeObject(arg3));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_set_7f6a29990ec32206() { return handleError(function (arg0, arg1, arg2, arg3) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set(getStringFromWasm0(arg1, arg2), takeObject(arg3));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_set_8282f7e0d2d01336(arg0, arg1, arg2) {
    const ret = getObject(arg0).set(getObject(arg1), getObject(arg2));
    return addHeapObject(ret);
}
export function __wbg_set_account_cryptographic_state_9dc50adcf0bc082c(arg0, arg1) {
    const ret = getObject(arg0).set_account_cryptographic_state(takeObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_set_autotype_enabled_1d387b4b18f84ce5() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).set_autotype_enabled(arg1 !== 0);
    return addHeapObject(ret);
}, arguments); }
export function __wbg_set_autotype_keyboard_shortcut_11fdede8d2b59540() { return handleError(function (arg0, arg1, arg2) {
    var v0 = getArrayJsValueFromWasm0(arg1, arg2);
    wasm.__wbindgen_free(arg1, arg2 * 4, 4);
    const ret = getObject(arg0).set_autotype_keyboard_shortcut(v0);
    return addHeapObject(ret);
}, arguments); }
export function __wbg_set_body_877d5251e78ca815(arg0, arg1) {
    getObject(arg0).body = getObject(arg1);
}
export function __wbg_set_c4ab51fa12cc1d14() { return handleError(function (arg0, arg1, arg2, arg3) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set(getStringFromWasm0(arg1, arg2), takeObject(arg3));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_set_cache_7a23201e29cbd632(arg0, arg1) {
    getObject(arg0).cache = __wbindgen_enum_RequestCache[arg1];
}
export function __wbg_set_credentials_bb5277b4006149d4(arg0, arg1) {
    getObject(arg0).credentials = __wbindgen_enum_RequestCredentials[arg1];
}
export function __wbg_set_d2d33b52458e984a(arg0, arg1, arg2) {
    getObject(arg0)[arg1 >>> 0] = takeObject(arg2);
}
export function __wbg_set_dc45dcc224b20df8() { return handleError(function (arg0, arg1, arg2, arg3) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set(getStringFromWasm0(arg1, arg2), takeObject(arg3));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_set_e4b9a833d288759a(arg0, arg1, arg2) {
    getObject(arg0)[takeObject(arg1)] = takeObject(arg2);
}
export function __wbg_set_encrypted_pin_3c0f7a848a506d87(arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set_encrypted_pin(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}
export function __wbg_set_ephemeral_pin_envelope_3314d553cac488e2(arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set_ephemeral_pin_envelope(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}
export function __wbg_set_feb3714f475485ba(arg0, arg1, arg2) {
    getObject(arg0).set(getArrayU8FromWasm0(arg1, arg2));
}
export function __wbg_set_headers_6d75a7df4eb22716(arg0, arg1) {
    getObject(arg0).headers = getObject(arg1);
}
export function __wbg_set_kdf_config_3b70f2ec2b438f87(arg0, arg1) {
    const ret = getObject(arg0).set_kdf_config(takeObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_set_last_activity_b18be8472f582e02() { return handleError(function (arg0, arg1, arg2) {
    const ret = getObject(arg0).set_last_activity(takeObject(arg1), arg2);
    return addHeapObject(ret);
}, arguments); }
export function __wbg_set_last_manual_lock_7877a7643006f9dc() { return handleError(function (arg0, arg1, arg2) {
    const ret = getObject(arg0).set_last_manual_lock(takeObject(arg1), arg2);
    return addHeapObject(ret);
}, arguments); }
export function __wbg_set_masterpassword_unlock_data_3d3dc1387b2c0fcc(arg0, arg1) {
    const ret = getObject(arg0).set_masterpassword_unlock_data(takeObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_set_method_639e69af35614d36(arg0, arg1, arg2) {
    getObject(arg0).method = getStringFromWasm0(arg1, arg2);
}
export function __wbg_set_mode_07e051ad8b4e2126(arg0, arg1) {
    getObject(arg0).mode = __wbindgen_enum_RequestMode[arg1];
}
export function __wbg_set_name_f7e16b7030572823(arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        getObject(arg0).name = getStringFromWasm0(arg1, arg2);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}
export function __wbg_set_onerror_01c46f9c43941951(arg0, arg1) {
    getObject(arg0).onerror = getObject(arg1);
}
export function __wbg_set_onsuccess_8fa3ed2b93e36cae(arg0, arg1) {
    getObject(arg0).onsuccess = getObject(arg1);
}
export function __wbg_set_persistent_pin_envelope_4a7a3fe8070d15fd(arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set_persistent_pin_envelope(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}
export function __wbg_set_pin_length_80ac8e9e2c91bf0e(arg0, arg1) {
    const ret = getObject(arg0).set_pin_length(arg1 >>> 0);
    return addHeapObject(ret);
}
export function __wbg_set_referrer_413a47ffe5e2e157(arg0, arg1, arg2) {
    getObject(arg0).referrer = getStringFromWasm0(arg1, arg2);
}
export function __wbg_set_referrer_policy_f3e837a21403cf06(arg0, arg1) {
    getObject(arg0).referrerPolicy = __wbindgen_enum_ReferrerPolicy[arg1];
}
export function __wbg_set_signal_0b2eee78907e5ba7(arg0, arg1) {
    getObject(arg0).signal = getObject(arg1);
}
export function __wbg_set_type_609b0cea6429d7bb(arg0, arg1, arg2) {
    getObject(arg0).type = getStringFromWasm0(arg1, arg2);
}
export function __wbg_set_user_key_1fd2f222f3dcff34(arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set_user_key(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}
export function __wbg_set_user_key_id_40ecf972163f8f92(arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        const ret = getObject(arg0).set_user_key_id(getStringFromWasm0(arg1, arg2));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}
export function __wbg_set_v2_encrypted_migrations_grace_period_start_f3bda4e93c2a6494(arg0, arg1) {
    const ret = getObject(arg0).set_v2_encrypted_migrations_grace_period_start(takeObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_set_v2_upgrade_token_80393502536a342e(arg0, arg1) {
    const ret = getObject(arg0).set_v2_upgrade_token(takeObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_set_variant_84aee572007dabb0(arg0, arg1, arg2) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg1;
        deferred0_1 = arg2;
        getObject(arg0).variant = getStringFromWasm0(arg1, arg2);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}
export function __wbg_set_webauthn_prf_unlock_data_7accb9f14f3c2ca9(arg0, arg1) {
    const ret = getObject(arg0).set_webauthn_prf_unlock_data(takeObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_signal_bc05eea7fa8786a2(arg0) {
    const ret = getObject(arg0).signal;
    return addHeapObject(ret);
}
export function __wbg_signal_fac908876f45725d(arg0) {
    const ret = getObject(arg0).signal;
    return addHeapObject(ret);
}
export function __wbg_slice_755033ec72548d4a(arg0, arg1, arg2) {
    const ret = getObject(arg0).slice(arg1 >>> 0, arg2 >>> 0);
    return addHeapObject(ret);
}
export function __wbg_stack_575c4e0918581b9c(arg0, arg1) {
    const ret = getObject(arg1).stack;
    const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
}
export function __wbg_static_accessor_GLOBAL_THIS_003ee833af9699fc() {
    const ret = typeof globalThis === 'undefined' ? undefined : globalThis;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_static_accessor_GLOBAL_e4293fb22cbe77da() {
    const ret = typeof global === 'undefined' ? undefined : global;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_static_accessor_SELF_53bb20457401453d() {
    const ret = typeof self === 'undefined' ? undefined : self;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_static_accessor_WINDOW_b5e0810bfecb7feb() {
    const ret = typeof window === 'undefined' ? undefined : window;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_static_accessor_performance_23586de9eb950283() {
    const ret = performance;
    return addHeapObject(ret);
}
export function __wbg_status_cb85b6c8d1769fa1(arg0) {
    const ret = getObject(arg0).status;
    return ret;
}
export function __wbg_stringify_0a0fbf2ef722380a() { return handleError(function (arg0) {
    const ret = JSON.stringify(getObject(arg0));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_subarray_58f388a9247ac0bb(arg0, arg1, arg2) {
    const ret = getObject(arg0).subarray(arg1 >>> 0, arg2 >>> 0);
    return addHeapObject(ret);
}
export function __wbg_suppress_vault_timeout_bdfdfa91f2ee0a0c() { return handleError(function (arg0, arg1, arg2) {
    const ret = getObject(arg0).suppress_vault_timeout(takeObject(arg1), arg2);
    return addHeapObject(ret);
}, arguments); }
export function __wbg_target_e5cd9c7aa87dd8df(arg0) {
    const ret = getObject(arg0).target;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_text_5240eb2c41de8292() { return handleError(function (arg0) {
    const ret = getObject(arg0).text();
    return addHeapObject(ret);
}, arguments); }
export function __wbg_then_656f253a5dd7d8ea(arg0, arg1, arg2) {
    const ret = getObject(arg0).then(getObject(arg1), getObject(arg2));
    return addHeapObject(ret);
}
export function __wbg_then_e3f7f2d365708be8(arg0, arg1) {
    const ret = getObject(arg0).then(getObject(arg1));
    return addHeapObject(ret);
}
export function __wbg_transaction_a33b157a857a5e54() { return handleError(function (arg0, arg1, arg2) {
    const ret = getObject(arg0).transaction(getObject(arg1), __wbindgen_enum_IdbTransactionMode[arg2]);
    return addHeapObject(ret);
}, arguments); }
export function __wbg_unlock_biometrics_41cb9301ce7d5b80() { return handleError(function (arg0, arg1) {
    const ret = getObject(arg0).unlock_biometrics(takeObject(arg1));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_unlock_user_3f7ffef6bb145460() { return handleError(function (arg0, arg1, arg2, arg3) {
    let deferred0_0;
    let deferred0_1;
    try {
        deferred0_0 = arg2;
        deferred0_1 = arg3;
        const ret = getObject(arg0).unlock_user(takeObject(arg1), getStringFromWasm0(arg2, arg3));
        return addHeapObject(ret);
    } finally {
        wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
    }
}, arguments); }
export function __wbg_updateStatus_bfa627d5ee62eba3() { return handleError(function (arg0, arg1, arg2, arg3) {
    const ret = getObject(arg0).updateStatus(takeObject(arg1), getStringFromWasm0(arg2, arg3));
    return addHeapObject(ret);
}, arguments); }
export function __wbg_url_9fadea28ec624f1d(arg0, arg1) {
    const ret = getObject(arg1).url;
    const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
    getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
}
export function __wbg_value_e0f328965e184931(arg0) {
    const ret = getObject(arg0).value;
    return addHeapObject(ret);
}
export function __wbg_view_3b708d3bdaf3fc96(arg0) {
    const ret = getObject(arg0).view;
    return isLikeNone(ret) ? 0 : addHeapObject(ret);
}
export function __wbg_warn_1fa70cf6da720ec0(arg0, arg1, arg2, arg3) {
    console.warn(getObject(arg0), getObject(arg1), getObject(arg2), getObject(arg3));
}
export function __wbg_warn_228ff2257384d295(arg0) {
    console.warn(getObject(arg0));
}
export function __wbindgen_generic_0000000000000001(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Externref], shim_idx: 624, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___wasm_bindgen_ba64a1eca2f8cf26___JsValue__core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000002(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Externref], shim_idx: 855, ret: Unit, inner_ret: Some(Unit) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___wasm_bindgen_ba64a1eca2f8cf26___JsValue______true_);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000003(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [NamedExternref("Array<any>")], shim_idx: 362, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___tsify_152288dd8c2980a___ts__Ts_bitwarden_ipc_f5bb4866df04d5b0___traits__communication_backend__BroadcastResolution___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000004(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [NamedExternref("BroadcastResolution")], shim_idx: 362, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___tsify_152288dd8c2980a___ts__Ts_bitwarden_ipc_f5bb4866df04d5b0___traits__communication_backend__BroadcastResolution___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__499);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000005(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [NamedExternref("Event")], shim_idx: 240, ret: Unit, inner_ret: Some(Unit) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___web_sys_11a284906416838e___features__gen_Event__Event______true_);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000006(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [NamedExternref("OnePasswordSsoEnrollment")], shim_idx: 362, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___tsify_152288dd8c2980a___ts__Ts_bitwarden_ipc_f5bb4866df04d5b0___traits__communication_backend__BroadcastResolution___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__501);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000007(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Option(NamedExternref("Kdf"))], shim_idx: 246, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000008(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Option(NamedExternref("MasterPasswordUnlockData"))], shim_idx: 246, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__503);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000009(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Option(NamedExternref("V2EncryptedMigrationsGracePeriodStart"))], shim_idx: 246, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__504);
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000000a(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Option(NamedExternref("V2UpgradeToken"))], shim_idx: 246, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__505);
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000000b(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Option(NamedExternref("WebAuthnPrfUnlockData"))], shim_idx: 246, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__506);
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000000c(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Option(NamedExternref("WrappedAccountCryptographicState"))], shim_idx: 246, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__507);
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000000d(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Option(String)], shim_idx: 253, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_alloc_c990eba410507c7c___string__String___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_);
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000000e(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [Option(U32)], shim_idx: 255, ret: Result(Unit), inner_ret: Some(Result(Unit)) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_u32___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_);
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000000f(arg0, arg1) {
    // Cast intrinsic for `Closure(Closure { owned: true, function: Function { arguments: [], shim_idx: 459, ret: Unit, inner_ret: Some(Unit) }, mutable: true }) -> Externref`.
    const ret = makeMutClosure(arg0, arg1, wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke_______true_);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000010(arg0) {
    // Cast intrinsic for `F64 -> Externref`.
    const ret = arg0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000011(arg0) {
    // Cast intrinsic for `I64 -> Externref`.
    const ret = arg0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000012(arg0, arg1) {
    // Cast intrinsic for `Ref(Slice(U8)) -> NamedExternref("Uint8Array")`.
    const ret = getArrayU8FromWasm0(arg0, arg1);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000013(arg0, arg1) {
    // Cast intrinsic for `Ref(String) -> Externref`.
    const ret = getStringFromWasm0(arg0, arg1);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000014(arg0) {
    // Cast intrinsic for `U64 -> Externref`.
    const ret = BigInt.asUintN(64, arg0);
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000015(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("AcquiredCookie")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000016(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("CipherListView")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000017(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("CipherRiskResult")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000018(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("CipherView")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000019(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("EncryptionContext")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000001a(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("FlightRecorderEvent")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000001b(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("FolderView")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000001c(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("GranteeEmergencyAccess")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000001d(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("GrantorEmergencyAccess")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000001e(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("IpcEndpointSendResult")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_000000000000001f(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("OrganizationId")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000020(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("OrganizationUserBulkResponse")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000021(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("Policy")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000022(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("SendView")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000023(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("V1EmergencyAccessMembership")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000024(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("V1OrganizationMembership")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_generic_0000000000000025(arg0, arg1) {
    var v0 = getArrayJsValueFromWasm0(arg0, arg1);
    wasm.__wbindgen_free(arg0, arg1 * 4, 4);
    // Cast intrinsic for `Vector(NamedExternref("string")) -> Externref`.
    const ret = v0;
    return addHeapObject(ret);
}
export function __wbindgen_object_clone_ref(arg0) {
    const ret = getObject(arg0);
    return addHeapObject(ret);
}
export function __wbindgen_object_drop_ref(arg0) {
    takeObject(arg0);
}
function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke_______true_(arg0, arg1) {
    wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke_______true_(arg0, arg1);
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___wasm_bindgen_ba64a1eca2f8cf26___JsValue______true_(arg0, arg1, arg2) {
    wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___wasm_bindgen_ba64a1eca2f8cf26___JsValue______true_(arg0, arg1, addHeapObject(arg2));
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___web_sys_11a284906416838e___features__gen_Event__Event______true_(arg0, arg1, arg2) {
    wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___web_sys_11a284906416838e___features__gen_Event__Event______true_(arg0, arg1, addHeapObject(arg2));
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___js_sys_25c056533a369a60___Function_fn_wasm_bindgen_ba64a1eca2f8cf26___JsValue_____wasm_bindgen_ba64a1eca2f8cf26___sys__Undefined___js_sys_25c056533a369a60___Function_fn_wasm_bindgen_ba64a1eca2f8cf26___JsValue_____wasm_bindgen_ba64a1eca2f8cf26___sys__Undefined_______true_(arg0, arg1, arg2, arg3) {
    wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___js_sys_25c056533a369a60___Function_fn_wasm_bindgen_ba64a1eca2f8cf26___JsValue_____wasm_bindgen_ba64a1eca2f8cf26___sys__Undefined___js_sys_25c056533a369a60___Function_fn_wasm_bindgen_ba64a1eca2f8cf26___JsValue_____wasm_bindgen_ba64a1eca2f8cf26___sys__Undefined_______true_(arg0, arg1, addHeapObject(arg2), addHeapObject(arg3));
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___wasm_bindgen_ba64a1eca2f8cf26___JsValue__core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___wasm_bindgen_ba64a1eca2f8cf26___JsValue__core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(retptr, arg0, arg1, addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___tsify_152288dd8c2980a___ts__Ts_bitwarden_ipc_f5bb4866df04d5b0___traits__communication_backend__BroadcastResolution___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___tsify_152288dd8c2980a___ts__Ts_bitwarden_ipc_f5bb4866df04d5b0___traits__communication_backend__BroadcastResolution___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(retptr, arg0, arg1, addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___tsify_152288dd8c2980a___ts__Ts_bitwarden_ipc_f5bb4866df04d5b0___traits__communication_backend__BroadcastResolution___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__499(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___tsify_152288dd8c2980a___ts__Ts_bitwarden_ipc_f5bb4866df04d5b0___traits__communication_backend__BroadcastResolution___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__499(retptr, arg0, arg1, addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___tsify_152288dd8c2980a___ts__Ts_bitwarden_ipc_f5bb4866df04d5b0___traits__communication_backend__BroadcastResolution___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__501(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___tsify_152288dd8c2980a___ts__Ts_bitwarden_ipc_f5bb4866df04d5b0___traits__communication_backend__BroadcastResolution___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__501(retptr, arg0, arg1, addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(retptr, arg0, arg1, isLikeNone(arg2) ? 0 : addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__503(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__503(retptr, arg0, arg1, isLikeNone(arg2) ? 0 : addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__504(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__504(retptr, arg0, arg1, isLikeNone(arg2) ? 0 : addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__505(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__505(retptr, arg0, arg1, isLikeNone(arg2) ? 0 : addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__506(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__506(retptr, arg0, arg1, isLikeNone(arg2) ? 0 : addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__507(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_tsify_152288dd8c2980a___ts__Ts_bitwarden_core_7e8c5d22b5c19867___key_management__webauthn_prf__WebAuthnPrfUnlockData____core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true__507(retptr, arg0, arg1, isLikeNone(arg2) ? 0 : addHeapObject(arg2));
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_alloc_c990eba410507c7c___string__String___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        var ptr0 = isLikeNone(arg2) ? 0 : passStringToWasm0(arg2, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        var len0 = WASM_VECTOR_LEN;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_alloc_c990eba410507c7c___string__String___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(retptr, arg0, arg1, ptr0, len0);
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}

function wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_u32___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(arg0, arg1, arg2) {
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16) >>> 0;
        wasm.wasm_bindgen_ba64a1eca2f8cf26___convert__closures_____invoke___core_85d4df5a6cd98d09___option__Option_u32___core_85d4df5a6cd98d09___result__Result_____wasm_bindgen_ba64a1eca2f8cf26___JsError___true_(retptr, arg0, arg1, isLikeNone(arg2) ? Number.MAX_SAFE_INTEGER : (arg2) >>> 0);
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        if (r1) {
            throw takeObject(r0);
        }
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
    }
}


const __wbindgen_enum_IdbTransactionMode = ["readonly", "readwrite", "versionchange", "readwriteflush", "cleanup"];


const __wbindgen_enum_ReadableStreamType = ["bytes"];


const __wbindgen_enum_ReferrerPolicy = ["", "no-referrer", "no-referrer-when-downgrade", "origin", "origin-when-cross-origin", "unsafe-url", "same-origin", "strict-origin", "strict-origin-when-cross-origin"];


const __wbindgen_enum_RequestCache = ["default", "no-store", "reload", "no-cache", "force-cache", "only-if-cached"];


const __wbindgen_enum_RequestCredentials = ["omit", "same-origin", "include"];


const __wbindgen_enum_RequestMode = ["same-origin", "no-cors", "cors", "navigate"];
const AccountRecoveryAdministratorClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_accountrecoveryadministratorclient_free(ptr, 1));
const AccountRecoveryMemberClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_accountrecoverymemberclient_free(ptr, 1));
const AttachmentAdminClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_attachmentadminclient_free(ptr, 1));
const AttachmentsClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_attachmentsclient_free(ptr, 1));
const AuthClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_authclient_free(ptr, 1));
const CipherAdminClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_cipheradminclient_free(ptr, 1));
const CipherRiskClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_cipherriskclient_free(ptr, 1));
const CiphersClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_ciphersclient_free(ptr, 1));
const CollectionViewNodeItemFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_collectionviewnodeitem_free(ptr, 1));
const CollectionViewTreeFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_collectionviewtree_free(ptr, 1));
const CollectionsClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_collectionsclient_free(ptr, 1));
const CryptoCipherSuiteClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_cryptociphersuiteclient_free(ptr, 1));
const CryptoClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_cryptoclient_free(ptr, 1));
const CryptoSyncHandlerClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_cryptosynchandlerclient_free(ptr, 1));
const EmergencyAccessClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_emergencyaccessclient_free(ptr, 1));
const EncryptedMigratorClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_encryptedmigratorclient_free(ptr, 1));
const ExporterClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_exporterclient_free(ptr, 1));
const FlagsClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_flagsclient_free(ptr, 1));
const FlightRecorderClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_flightrecorderclient_free(ptr, 1));
const FoldersClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_foldersclient_free(ptr, 1));
const GeneratorClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_generatorclient_free(ptr, 1));
const ImporterClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_importerclient_free(ptr, 1));
const IncomingMessageFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_incomingmessage_free(ptr, 1));
const IntoUnderlyingByteSourceFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_intounderlyingbytesource_free(ptr, 1));
const IntoUnderlyingSinkFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_intounderlyingsink_free(ptr, 1));
const IntoUnderlyingSourceFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_intounderlyingsource_free(ptr, 1));
const InviteLinkAdminClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_invitelinkadminclient_free(ptr, 1));
const InviteLinkClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_invitelinkclient_free(ptr, 1));
const InviteLinkUserClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_invitelinkuserclient_free(ptr, 1));
const IpcClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_ipcclient_free(ptr, 1));
const IpcClientSubscriptionFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_ipcclientsubscription_free(ptr, 1));
const IpcCommunicationBackendFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_ipccommunicationbackend_free(ptr, 1));
const LoginClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_loginclient_free(ptr, 1));
const ManagedSettingsClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_managedsettingsclient_free(ptr, 1));
const MlDsaKeyPairFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_mldsakeypair_free(ptr, 1));
const OnePasswordAccountFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_onepasswordaccount_free(ptr, 1));
const OrganizationCryptoManagementClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_organizationcryptomanagementclient_free(ptr, 1));
const OrganizationDomainsClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_organizationdomainsclient_free(ptr, 1));
const OrganizationUsersManagementClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_organizationusersmanagementclient_free(ptr, 1));
const OutgoingMessageFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_outgoingmessage_free(ptr, 1));
const PasswordManagerClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_passwordmanagerclient_free(ptr, 1));
const PinSettingsClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_pinsettingsclient_free(ptr, 1));
const PlatformClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_platformclient_free(ptr, 1));
const PolicyClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_policyclient_free(ptr, 1));
const PureCryptoFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_purecrypto_free(ptr, 1));
const RegistrationClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_registrationclient_free(ptr, 1));
const SdkRandomNumberClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_sdkrandomnumberclient_free(ptr, 1));
const SendAccessClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_sendaccessclient_free(ptr, 1));
const SendClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_sendclient_free(ptr, 1));
const SendReceiveClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_sendreceiveclient_free(ptr, 1));
const SendSyncHandlerClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_sendsynchandlerclient_free(ptr, 1));
const ServerCommunicationConfigClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_servercommunicationconfigclient_free(ptr, 1));
const SharedUnlockPeerFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_sharedunlockpeer_free(ptr, 1));
const StateBridgeClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_statebridgeclient_free(ptr, 1));
const StateClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_stateclient_free(ptr, 1));
const TotpClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_totpclient_free(ptr, 1));
const UnlockClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_unlockclient_free(ptr, 1));
const UserCryptoManagementClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_usercryptomanagementclient_free(ptr, 1));
const VaultClientFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_vaultclient_free(ptr, 1));
const WebConnectorResponderFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_webconnectorresponder_free(ptr, 1));

function addHeapObject(obj) {
    if (heap_next === heap.length) heap.push(heap.length + 1);
    const idx = heap_next;
    heap_next = heap[idx];

    heap[idx] = obj;
    return idx;
}

function _assertClass(instance, klass) {
    if (!(instance instanceof klass)) {
        throw new Error(`expected instance of ${klass.name}`);
    }
}

function addBorrowedObject(obj) {
    if (stack_pointer == 1) throw new Error('out of js stack');
    heap[--stack_pointer] = obj;
    return stack_pointer;
}

const CLOSURE_DTORS = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(state => wasm.__wbindgen_destroy_closure(state.a, state.b));

function debugString(val) {
    switch (typeof val) {
        // primitive types
        case 'number':
        case 'boolean':
        case 'undefined':
        return `${val}`;
        case 'string':
        return JSON.stringify(val);
        case 'bigint':
        return `${val}n`;
        case 'symbol':
        return val.description !== undefined
            ? `Symbol(${val.description})`
            : 'Symbol';
        case 'function':
        return typeof val.name === 'string' && val.name !== ''
            ? `Function(${val.name})`
            : 'Function';
        case 'object': {
            if (val === null) {
                return 'null';
            }
            // objects
            if (Array.isArray(val)) {
                return '[' + Array.from(val, debugString).join(', ') + ']';
            }
            // errors
            if (val instanceof Error) {
                return `${val.name}: ${val.message}\n${val.stack}`;
            }

            const toStringOutput = toString.call(val);
            // Test for built-in
            const className = /\[object ([^\]]+)\]/.exec(toStringOutput)?.[1];

            // Failed to match the standard '[object ClassName]'
            if (className === undefined) {
                return toStringOutput;
            }
            if (className === 'Object') {
                // we're a user defined class or Object
                // JSON.stringify avoids problems with cycles, and is generally much
                // easier than looping through ownProperties of `val`.
                try {
                    return 'Object(' + JSON.stringify(val) + ')';
                } catch (_) {
                    return 'Object';
                }
            }
            // TODO we could test for more things here, like `Set`s and `Map`s.
            return className;
        }
        // Per MDN: 'This list of values is exhaustive.'
        // https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/typeof#description
    }
}

function dropObject(idx) {
    if (idx < 1028) return;
    heap[idx] = heap_next;
    heap_next = idx;
}

function getArrayJsValueFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    const mem = getDataViewMemory0();
    const result = [];
    for (let i = ptr; i < ptr + 4 * len; i += 4) {
        result.push(takeObject(mem.getUint32(i, true)));
    }
    return result;
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function getObject(idx) { return heap[idx]; }

function handleError(f, args) {
    try {
        return f.apply(this, args);
    } catch (e) {
        wasm.__wbindgen_exn_store(addHeapObject(e));
    }
}

let heap = new Array(1024).fill(undefined);
heap.push(undefined, null, true, false);

let heap_next = heap.length;

function isLikeNone(x) {
    return x === undefined || x === null;
}

function makeMutClosure(arg0, arg1, f) {
    const state = { a: arg0, b: arg1, cnt: 1 };
    const real = (...args) => {

        // First up with a closure we increment the internal reference
        // count. This ensures that the Rust closure environment won't
        // be deallocated while we're invoking it.
        state.cnt++;
        const a = state.a;
        state.a = 0;
        try {
            return f(a, state.b, ...args);
        } finally {
            state.a = a;
            real._wbg_cb_unref();
        }
    };
    real._wbg_cb_unref = () => {
        if (--state.cnt === 0) {
            wasm.__wbindgen_destroy_closure(state.a, state.b);
            state.a = 0;
            CLOSURE_DTORS.unregister(state);
        }
    };
    CLOSURE_DTORS.register(real, state, state);
    return real;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayJsValueToWasm0(array, malloc) {
    const ptr = malloc(array.length * 4, 4) >>> 0;
    const mem = getDataViewMemory0();
    for (let i = 0; i < array.length; i++) {
        mem.setUint32(ptr + 4 * i, addHeapObject(array[i]), true);
    }
    WASM_VECTOR_LEN = array.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

let stack_pointer = 1024;

function takeObject(idx) {
    const ret = getObject(idx);
    dropObject(idx);
    return ret;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;


let wasm;
export function __wbg_set_wasm(val) {
    wasm = val;
}
