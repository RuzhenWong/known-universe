package com.knownuniverse.model;

import com.baomidou.mybatisplus.annotation.*;

@TableName("announcement")
public class Announcement {
    @TableId(type = IdType.AUTO)
    public Long id;
    public String body;
    public Long at;
    public Long until;
}
