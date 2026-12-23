package com.knownuniverse.model;

import com.baomidou.mybatisplus.annotation.*;

@TableName("admin_user")
public class AdminUser {
    @TableId(type = IdType.AUTO)
    public Long id;
    public String username;
    public String passwordHash;
    /** SHA-256 of the current session token; the token itself is never stored */
    public String tokenHash;
    public Long tokenExpires;
    public Long createdAt;
    public Long lastLogin;
}
