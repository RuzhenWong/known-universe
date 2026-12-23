package com.knownuniverse.model;

import com.baomidou.mybatisplus.annotation.*;

@TableName("sky_event")
public class SkyEvent {
    @TableId(type = IdType.AUTO)
    public Long id;
    public String kind;
    public String sub;
    public Long at;
    public Long winStart;
    public Long winEnd;
    public Double val;
    public String params;
    public Long createdAt;
}
