package com.knownuniverse.model;

import com.baomidou.mybatisplus.annotation.*;

/** One line per data update attempt (online refresh, upload, rollback). */
@TableName("dataset_log")
public class DatasetLog {
    @TableId(type = IdType.AUTO)
    public Long id;
    public String dataset;
    public Long at;
    /** refresh, upload, rollback */
    public String action;
    /** auto or admin */
    public String actor;
    public Integer ok;
    public Integer records;
    public String detail;
}
