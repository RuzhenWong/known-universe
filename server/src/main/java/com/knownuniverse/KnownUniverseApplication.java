package com.knownuniverse;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
@MapperScan("com.knownuniverse.mapper")
public class KnownUniverseApplication {
    public static void main(String[] args) {
        SpringApplication.run(KnownUniverseApplication.class, args);
    }
}
