

<style>
.markdown-body table {min-width: 100%;width: 100%;display: table;}
thead {min-width: 100%;width: 100%;}
th {min-width: 60%;width: 60%;}
th:last-child {min-width: 20%;width: 20%;}
th:first-child {min-width: 20%;width: 20%;}
</style>



# Scout Report - Xavier_vault - 2026-12-28

## Summary

| <span style="color:green">Crate</span> | <span style="color:green">Status</span> | <span style="color:green">Critical</span> | <span style="color:green">Medium</span> | <span style="color:green">Minor</span> | <span style="color:green">Enhancement</span> | 
| - | - | - | - | - | - | 
| xavier_spot_desk | Analyzed | 2 | 3 | 0 | 2 | 


Issues found:



- [Integer Overflow Or Underflow](#integer-overflow-or-underflow) (2 results) (Critical)

- [Soroban Version](#soroban-version) (2 results) (Enhancement)

- [Front Running](#front-running) (2 results) (Medium)

- [Unsafe Unwrap](#unsafe-unwrap) (1 results) (Medium)



## Arithmetic



### Integer Overflow Or Underflow

**Impact:** Critical

**Issue:** Potential for integer arithmetic overflow/underflow. Consider checked, wrapping or saturating arithmetic.

**Description:** An overflow/underflow is typically caught and generates an error. When it is not caught, the operation will result in an inexact result which could lead to serious problems.

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/integer-overflow-or-underflow)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 2 | contracts | [lib.rs:66:33 - 66:56](contracts/spot-desk/src/lib.rs) |
| 3 | contracts | [lib.rs:73:50 - 73:73](contracts/spot-desk/src/lib.rs) |



## Best Practices



### Soroban Version

**Impact:** Enhancement

**Issue:** Use the latest version of Soroban

**Description:** Using a older version of Soroban can be dangerous, as it may have bugs or security issues. Use the latest version available.

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/soroban-version)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 0 | contracts | [lib.rs:1:1 - 1:1](contracts/spot-desk/src/lib.rs) |


### Storage Change Events

**Impact:** Enhancement

**Issue:** Consider emiting an event when storage is modified

**Description:** Emiting an event when storage changes is a good practice to make the contracts more transparent and usable to its clients and observers

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/soroban/storage-change-events)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 6 | contracts | [lib.rs:49:5 - 49:58](contracts/spot-desk/src/lib.rs) |



## MEV



### Front Running

**Impact:** Medium

**Issue:** The transferred amount should be checked against a minimum to prevent front-running

**Description:** This lint checks for potential front-running vulnerabilities in token transfers

[**Learn More**](Consider implementing a minimum amount check before the transfer)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 4 | contracts | [lib.rs:86:9 - 86:82](contracts/spot-desk/src/lib.rs) |
| 5 | contracts | [lib.rs:102:9 - 102:86](contracts/spot-desk/src/lib.rs) |



## Error Handling



### Unsafe Unwrap

**Impact:** Medium

**Issue:** Unsafe usage of `unwrap`

**Description:** This vulnerability class pertains to the inappropriate usage of the unwrap method in Rust, which is commonly employed for error handling. The unwrap method retrieves the inner value of an Option or Result, but if an error or None occurs, it triggers a panic and crashes the program.    

[**Learn More**](https://coinfabrik.github.io/scout-audit/docs/detectors/rust/unsafe-unwrap)

#### Findings

| ID  | Package | File Location |
| --- | ------- | ------------- |
| 1 | contracts | [lib.rs:40:5 - 40:56](contracts/spot-desk/src/lib.rs) |


